import { parse as toml } from 'smol-toml';
import { parseTree, getNodeValue, modify, applyEdits } from 'jsonc-parser/lib/esm/main.js';
import { join, isAbsolute, normalize } from 'node:path';
import { randomUUID } from 'node:crypto';
import { lstat, readFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual as equal } from 'node:util';

const clients = ['codex', 'claude', 'antigravity'];
const invalid = () => {
  throw Error('ساختار تنظیمات این برنامه قابل ویرایش خودکار نیست. از تنظیم دستی استفاده کنید.');
};
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const pathKey = (value) =>
  process.platform === 'win32' ? normalize(value).toLowerCase() : normalize(value);
function parse(text, client) {
  const clean = text.replace(/^\uFEFF/, '');
  if (client === 'codex') return structuredClone(toml(clean));
  if (!clean.trim()) return {};
  const errors = [];
  const root = parseTree(clean, errors, {
    allowTrailingComma: client === 'antigravity',
    disallowComments: client === 'claude',
  });
  if (errors.length || root?.type !== 'object') invalid();
  function unique(node) {
    if (node.type === 'object') {
      const names = node.children.map((pair) => pair.children[0].value);
      if (new Set(names).size !== names.length) invalid();
    }
    node.children?.forEach(unique);
  }
  unique(root);
  return JSON.parse(JSON.stringify(getNodeValue(root)));
}

function editToml(text, existing, target) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(eol);
  const key = /^\s*\[(mcp_servers\.luma(?:\.env)?)\]\s*(?:#.*)?$/;
  if (existing) {
    // Codex can wrap long argument lists. Reparse and compare the entire document before writing.
    let section = '';
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*\[/.test(line)) {
        section = line.match(key)?.[1] || '';
        if (section && !target) lines[i] = null;
      } else if (section) {
        if (!line.trim() || line.trimStart().startsWith('#')) continue;
        if (section === 'mcp_servers.luma' && /^\s*args\s*=\s*\[\s*(?:#.*)?$/.test(line)) {
          let end = i + 1;
          while (end < lines.length && !/^\s*\]\s*(?:#.*)?$/.test(lines[end])) end++;
          if (end === lines.length) invalid();
          for (let n = i + 1; n <= end; n++) lines[n] = '';
          if (!target) lines[i] = null;
          else lines[i] = 'args = ' + JSON.stringify(target.args);
          i = end;
          continue;
        }
        if (!target) {
          lines[i] = null;
          continue;
        }
        const match = line.match(/^(\s*)(command|args|enabled)(\s*=\s*)/);
        if (match && section === 'mcp_servers.luma') {
          const name = match[2];
          if (!equal(existing[name], target[name])) lines[i] = match[0] + JSON.stringify(target[name]);
        }
      }
    }
    return lines.filter((line) => line !== null).join(eol);
  }
  return (
    text +
    (text.endsWith('\n') || !text ? '' : eol) +
    [
      '[mcp_servers.luma]',
      'command = ' + JSON.stringify(target.command),
      'args = ' + JSON.stringify(target.args),
      '[mcp_servers.luma.env]',
      'ELECTRON_RUN_AS_NODE = "1"',
      '',
    ].join(eol)
  );
}

function editJson(text, target) {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const raw = text.slice(bom.length).trim() ? text.slice(bom.length) : '{}\n';
  const edits = modify(raw, ['mcpServers', 'luma'], target, {
    formattingOptions: { insertSpaces: true, tabSize: 2, eol: raw.includes('\r\n') ? '\r\n' : '\n' },
  });
  return bom + applyEdits(raw, edits);
}

async function snapshot(path) {
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 32 * 1024 * 1024) invalid();
    const text = await readFile(path, 'utf8');
    if (text.includes('\ufffd')) invalid();
    return text;
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}
async function commit(path, original, text) {
  await mkdir(join(path, '..'), { recursive: true, mode: 0o700 });
  const tmp = path + '.luma-' + randomUUID() + '.tmp';
  try {
    await writeFile(tmp, text, { flag: 'wx', mode: 0o600, flush: true });
    if ((await snapshot(path)) !== original) throw Error('تنظیمات هم‌زمان تغییر کرد. دوباره تلاش کنید.');
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}

function classify(entry, config) {
  if (entry === undefined) return 'available';
  if (
    !isObject(entry) ||
    typeof entry.command !== 'string' ||
    !Array.isArray(entry.args) ||
    entry.args.length !== 2 ||
    !entry.args.every((v) => typeof v === 'string') ||
    !/(^|[\\/])server\.cjs$/.test(entry.args[0]) ||
    pathKey(entry.args[1]) !== pathKey(config.args[1]) ||
    entry.env?.ELECTRON_RUN_AS_NODE !== '1' ||
    entry.url ||
    entry.serverUrl
  )
    return 'conflict';
  if (entry.enabled === false || entry.disabled === true) return 'disabled';
  return pathKey(entry.command) === pathKey(config.command) &&
    pathKey(entry.args[0]) === pathKey(config.args[0])
    ? 'configured'
    : 'outdated';
}

// Paths and executable arguments come only from the main process. The renderer gets status codes.
export function setupClients(home, config, env = process.env) {
  const base = (name, dir) => (env[name] && isAbsolute(env[name]) ? env[name] : join(home, dir));
  const paths = {
    codex: join(base('CODEX_HOME', '.codex'), 'config.toml'),
    claude: join(
      env.CLAUDE_CONFIG_DIR && isAbsolute(env.CLAUDE_CONFIG_DIR) ? env.CLAUDE_CONFIG_DIR : home,
      '.claude.json',
    ),
    antigravity: join(home, '.gemini', 'config', 'mcp_config.json'),
  };
  const pending = new Set();
  async function handle(client, op = 'status') {
    if (!clients.includes(client) || !['status', 'apply', 'remove'].includes(op)) invalid();
    const path = paths[client],
      key = client === 'codex' ? 'mcp_servers' : 'mcpServers';
    if (pending.has(client)) throw Error('در حال ثبت تنظیمات هستیم. کمی صبر کنید.');
    pending.add(client);
    try {
      const data = await snapshot(path);
      const doc = parse(data ?? '', client);
      if (doc[key] !== undefined && !isObject(doc[key])) invalid();
      const entry = doc[key]?.luma;
      const status = classify(entry, config);
      if (op === 'status') return status;
      if (status === 'conflict') throw Error('نام luma از قبل استفاده شده است. تنظیمات قبلی تغییر نکرد.');
      if ((op === 'remove' && status === 'available') || (op === 'apply' && status === 'configured'))
        return status;
      const target =
        op === 'remove' ? undefined : { ...entry, ...config, env: { ...entry?.env, ...config.env } };
      if (target) {
        if (client === 'claude') target.type = 'stdio';
        if (target.enabled === false) target.enabled = true;
        if (target.disabled === true) target.disabled = false;
      }
      const result =
        client === 'codex' ? editToml(data ?? '', entry, target) : editJson(data ?? '', target);
      doc[key] ??= {};
      if (target) doc[key].luma = target;
      else delete doc[key].luma;
      const after = parse(result, client);
      if (client === 'codex' && !target && after[key] === undefined && !Object.keys(doc[key]).length)
        delete doc[key];
      if (!equal(after, doc)) invalid();
      await commit(path, data, result);
      return classify(after[key]?.luma, config);
    } catch (error) {
      if (/^[آ-ی]/.test(error.message)) throw error;
      throw Error('تنظیمات برنامه خوانده یا ذخیره نشد. دسترسی فایل و قالب آن را بررسی کنید.');
    } finally {
      pending.delete(client);
    }
  }
  return async ({ client, op }) => {
    if (op === 'list')
      return Object.fromEntries(
        await Promise.all(clients.map(async (id) => [id, await handle(id).catch(() => 'unavailable')])),
      );
    return handle(client, op);
  };
}
