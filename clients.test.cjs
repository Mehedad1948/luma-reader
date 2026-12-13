const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { parse } = require('smol-toml');
const { setupClients } = require('./dist/bridge.cjs');
const files = {
  codex: '.codex/config.toml',
  claude: '.claude.json',
  antigravity: '.gemini/config/mcp_config.json',
};
for (const [client, file] of Object.entries(files)) {
  test(client + ' — isolated profile, idempotent install, update, conflict and removal', async (t) => {
    const home = await fs.mkdtemp(join(tmpdir(), 'luma-config-'));
    const path = join(home, file);
    const config = (version) => ({
      command: join(home, 'کتاب ها', version, 'Luma.exe'),
      args: [join(home, version, 'server.cjs'), join(home, 'library.sqlite')],
      env: { ELECTRON_RUN_AS_NODE: '1' },
    });
    const invoke = (op, version = '1') => setupClients(home, config(version), {})({ client, op });
    const codex = client === 'codex';
    const initial = codex
      ? '# settings\r\nmodel = "test"\r\n[mcp_servers.other]\r\ncommand = "other"\r\n'
      : JSON.stringify({ name: 'تست', mcpServers: { other: { command: 'other' } } });
    const read = () => fs.readFile(path, 'utf8');
    assert.equal(await invoke('status'), 'available');
    assert.equal(await invoke('apply'), 'configured');
    assert.equal(await invoke('remove'), 'available');
    await fs.writeFile(path, initial);
    assert.equal(await invoke('apply'), 'configured');
    const before = await read();
    assert.equal(await invoke('apply'), 'configured');
    assert.equal(await read(), before);
    if (codex) {
      const wrapped = before.replace(
        /^args = .+$/m,
        'args = [\r\n' +
          config('1')
            .args.map((v) => JSON.stringify(v) + ',')
            .join('\r\n') +
          '\r\n]',
      );
      await fs.writeFile(path, wrapped);
    }
    assert.equal(await invoke('status', '2'), 'outdated');
    assert.equal(await invoke('apply', '2'), 'configured');
    const after = await read();
    const settings = codex ? parse(after).mcp_servers : JSON.parse(after).mcpServers;
    assert.equal(settings.luma.command, config('2').command);
    assert.equal(settings.other.command, 'other');
    assert.equal(await invoke('remove', '2'), 'available');
    if (codex) assert.equal((await read()).trimEnd(), initial.trimEnd());
    else assert.deepEqual(JSON.parse(await read()), JSON.parse(initial));
    for (const broken of ['[bad', initial.replace('other', 'luma')]) {
      await fs.writeFile(path, broken);
      await assert.rejects(invoke('apply'));
      await assert.rejects(invoke('remove'));
      assert.equal(await read(), broken);
    }
    await fs.unlink(path);
    if (client === 'antigravity') await fs.rmdir(join(home, '.gemini', 'config'));
    if (client !== 'claude') await fs.rmdir(join(home, codex ? '.codex' : '.gemini'));
    await fs.rmdir(home);
  });
}
