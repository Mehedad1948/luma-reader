// The same section segmentation feeds the reader, in-app model and MCP.
export function splitUnit(text) {
  const out = [];
  let rest = text.trim();
  while (rest.length > 3200) {
    let cut = Math.max(rest.lastIndexOf('\n', 3200), rest.lastIndexOf('. ', 3199) + 1);
    if (cut < 1400) cut = rest.lastIndexOf(' ', 3200);
    if (cut < 1400) cut = /[\ud800-\udbff]/.test(rest[3199]) ? 3199 : 3200;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

const block =
  'h1,h2,h3,h4,h5,h6,p,hr,ol,ul,li,blockquote,pre,div,table,tbody,td,tr,th,section,aside,figcaption,figure,dl,dd,dt,img';
export function epubGroups(root) {
  const groups = [];
  function walk(parent) {
    let nodes = [];
    function flush() {
      const text = nodes
        .map((n) => n.textContent)
        .join('')
        .trim();
      if (text && text !== '***') groups.push({ nodes, texts: splitUnit(text) });
      nodes = [];
    }
    for (const n of parent.childNodes) {
      if (n.nodeType === 1 && (n.matches(block) || n.querySelector(block))) {
        flush();
        walk(n);
      } else nodes.push(n);
    }
    flush();
  }
  walk(root);
  return groups;
}

export async function translation(id, op, request = {}) {
  const result = await window.luma.index({ action: 'translation', id, op, ...request });
  if (!result || result.error) throw Error(result?.error || 'ذخیرهٔ ترجمه انجام نشد.');
  return result.value;
}

export async function pageSource(book, doc, part, groups, signal) {
  const range = await doc.chapter?.(part);
  signal?.throwIfAborted();
  const texts = groups
    ? groups.flatMap((g) => g.texts)
    : book.format === 'PDF'
      ? splitUnit(await doc.text(part))
      : epubGroups(await doc.section(part, false)).flatMap((g) => g.texts);
  signal?.throwIfAborted();
  const label = doc.labels[part].slice(0, 2048);
  return {
    part,
    texts,
    label,
    chapter: (range?.label || label).slice(0, 2048),
    first: range?.start ?? part,
  };
}

export async function preparePage(book, doc, part, forAgent = false, groups, signal) {
  const page = await pageSource(book, doc, part, groups, signal);
  signal?.throwIfAborted();
  await translation(book.id, 'register', { ...page, forAgent });
}

export async function readPage(book, doc, part, groups, signal) {
  await preparePage(book, doc, part, false, groups, signal);
  signal?.throwIfAborted();
  return translation(book.id, 'read', { part });
}
// Legacy exports use one-based EPUB body element numbers, including gaps for media.
export async function legacyEntries(file, book, doc, part) {
  const slug = doc.labels[part]
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const match = file.name.match(/^\d+-(.+)\.fa\.txt$/i);
  if (!slug || match?.[1].toLowerCase() !== slug)
    throw Error('نام فایل با عنوان فصل انتخاب‌شده مطابقت ندارد.');
  if (file.size > 5 * 1024 * 1024) throw Error('فایل ترجمه بزرگ‌تر از حد مجاز است.');
  const root = await doc.section(part, false);
  const groups = epubGroups(root);
  const rows = await readPage(book, doc, part, groups);

  const map = new Map();
  let pos = 0;
  for (const g of groups) {
    const block = g.nodes[0].parentElement.closest('[data-body-number]');
    const n = Number(block?.dataset.bodyNumber);
    if (n) map.set(n, map.has(n) || g.texts.length !== 1 ? null : rows[pos]);
    pos += g.texts.length;
  }
  const seen = new Set(),
    entries = [];
  for (const line of (await file.text()).split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const pair = line.match(/^(\d+)\t(.+)$/);
    const number = Number(pair?.[1]);
    const unit = map.get(number);
    if (!unit || seen.has(number) || !pair[2].trim() || line.includes('\ufffd'))
      throw Error('بند ' + (number || 'نامعتبر') + ' با ساختار فصل مطابقت ندارد. فایلی وارد نشد.');
    seen.add(number);
    if (!unit.translation)
      entries.push({ unitId: unit.unitId, translation: pair[2].replaceAll('\\n', '\n'), revision: 0 });
  }
  return entries;
}
