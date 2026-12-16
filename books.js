import JSZip from 'jszip';
import { getDocument, GlobalWorkerOptions, TextLayer } from 'pdfjs-dist';

const local = (file) => new URL(file, location.href).href;
GlobalWorkerOptions.workerSrc = local('pdf.worker.min.mjs');
const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
const clean = (node) => node?.textContent?.trim() || '';
const pathOf = (base, ref) => {
  if (!ref || /^(?:[a-z]+:|\/\/)/i.test(ref)) return '';
  const path = new URL(ref, 'https://epub.local/' + base).pathname.slice(1);
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};

async function epub(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const items = Object.values(zip.files);
  const invalid = () => Error('ساختار EPUB پشتیبانی نمی‌شود یا فایل آسیب دیده است.');
  if (
    items.length > 20000 ||
    items.reduce((sum, item) => sum + (item._data?.uncompressedSize || 0), 0) > 700 * 1024 * 1024
  )
    throw invalid();
  async function read(path, type = 'string') {
    const file = zip.file(path);
    if (!file || file._data.uncompressedSize > 40 * 1024 * 1024) throw invalid();
    return file.async(type);
  }
  const container = xml(await read('META-INF/container.xml'));
  const opf = container.querySelector('rootfile')?.getAttribute('full-path');
  if (!opf) throw invalid();
  const pkg = xml(await read(opf));
  const manifest = new Map(
    [...pkg.querySelectorAll('manifest > item')].map((item) => [
      item.id,
      {
        path: pathOf(opf, item.getAttribute('href')),
        properties: item.getAttribute('properties') || '',
        type: item.getAttribute('media-type'),
      },
    ]),
  );
  const all = [...manifest.values()];
  const paths = [...pkg.querySelectorAll('spine > itemref')]
    .map((ref) => manifest.get(ref.getAttribute('idref'))?.path)
    .filter(Boolean);
  if (!paths.length) throw invalid();
  const titles = new Map();
  const nav =
    all.find((item) => item.properties.split(' ').includes('nav')) ||
    all.find((item) => item.type === 'application/x-dtbncx+xml');
  if (nav && zip.file(nav.path)) {
    const toc = xml(await read(nav.path));
    for (const element of toc.querySelectorAll('nav a,navPoint > content')) {
      const path = pathOf(nav.path, element.getAttribute('href') || element.getAttribute('src'));
      const label = clean(
        element.localName === 'a' ? element : element.parentElement.querySelector('navLabel'),
      );
      if (label && !titles.has(path)) titles.set(path, label);
    }
  }
  async function picture(path) {
    const type = all.find((item) => item.path === path)?.type;
    if (!/^image\/(png|jpe?g|gif|webp|avif)$/i.test(type) || !zip.file(path)) return '';
    return 'data:' + type + ';base64,' + (await read(path, 'base64'));
  }
  const coverId = pkg.querySelector('meta[name="cover"]')?.getAttribute('content');
  const cover =
    manifest.get(coverId) ||
    all.find((item) => item.properties.includes('cover-image')) ||
    all.find((item) => /cover\.(jpg|jpeg|png)$/i.test(item.path));
  let coverImage = '';
  if (cover) coverImage = await picture(cover.path).catch(() => '');
  const labels = paths.map((path, i) => titles.get(path) || 'بخش ' + (i + 1).toLocaleString('fa'));
  const allowed = new Set(
    'h1 h2 h3 h4 h5 h6 p br hr ol ul li em b strong i blockquote sup sub small pre code div span table tbody td tr th section aside figcaption figure dl dd dt ruby rt'.split(
      ' ',
    ),
  );
  const language = clean(pkg.querySelector('metadata > language'));
  async function section(index, withImages = true) {
    const path = paths[index];
    const raw = await read(path);
    const doc = xml(raw);
    const body = doc.querySelector('body') || new DOMParser().parseFromString(raw, 'text/html').body;
    const root = document.createElement('article');
    const pending = [];
    const bodyNumbers = new Map([...body.children].map((element, i) => [element, i + 1]));
    // Reconstruct only text, structural elements and local raster images.
    function copy(parent, source) {
      if (source.nodeType === 3) return parent.append(source.data);
      if (source.nodeType !== 1) return;
      const tag = source.localName.toLowerCase();
      if (['script', 'style', 'iframe', 'object', 'form', 'noscript'].includes(tag)) return;
      if (tag === 'img' || tag === 'image') {
        const img = document.createElement('img');
        if (!withImages) {
          parent.append(img);
          return;
        }
        const src =
          source.getAttribute('src') || source.getAttribute('href') || source.getAttribute('xlink:href');
        img.alt = source.getAttribute('alt') || '';
        parent.append(img);
        pending.push(
          picture(pathOf(path, src))
            .then((url) => {
              if (url) img.src = url;
              else img.hidden = true;
            })
            .catch(() => (img.hidden = true)),
        );
        return;
      }
      const el = document.createElement(allowed.has(tag) ? tag : 'span');
      if (parent === root) el.dataset.bodyNumber = bodyNumbers.get(source);
      if (source.id) el.dataset.anchor = source.id;
      if (tag === 'a') {
        const ref = source.getAttribute('href');
        const destination = paths.indexOf(pathOf(path, ref));
        if (destination >= 0) {
          el.dataset.target = destination;
          el.dataset.fragment = ref.split('#')[1] || '';
          el.setAttribute('role', 'link');
          el.tabIndex = 0;
        }
      }
      if (/^(rtl|ltr|auto)$/.test(source.getAttribute('dir'))) el.dir = source.getAttribute('dir');
      if (/^(p|h[1-6]|li|blockquote|td|div|br)$/.test(tag)) parent.append('\n');
      parent.append(el);
      for (const child of source.childNodes) copy(el, child);
    }
    for (const child of body.childNodes) copy(root, child);
    await Promise.all(pending);
    root.dir = 'auto';
    if (language) root.lang = language;
    return root;
  }
  return {
    title: clean(pkg.querySelector('metadata > title')),
    author: clean(pkg.querySelector('metadata > creator')),
    labels,
    cover: coverImage,
    section,
    text: async (i) => (await section(i, false)).textContent.trim(),
    dispose() {},
  };
}

async function pdf(bytes) {
  const task = getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    standardFontDataUrl: local('standard_fonts/'),
    cMapUrl: local('cmaps/'),
    cMapPacked: true,
    wasmUrl: local('wasm/'),
  });
  const doc = await task.promise.catch((error) => {
    task.destroy();
    throw Error(
      error.name === 'PasswordException'
        ? 'این PDF رمز دارد. نسخهٔ بدون رمز را انتخاب کنید.'
        : 'فایل PDF خوانده نشد.',
    );
  });
  const meta = await doc.getMetadata().catch(() => ({}));
  const labels = Array.from({ length: doc.numPages }, (_, i) => 'صفحهٔ ' + (i + 1).toLocaleString('fa'));
  // Resolve the top-level outline once. PDFs without usable destinations use individual pages.
  let outline;
  async function ranges() {
    const entries = (await doc.getOutline()) || [];
    const result = [];
    for (const entry of entries) {
      try {
        const dest = typeof entry.dest === 'string' ? await doc.getDestination(entry.dest) : entry.dest;
        if (!dest) continue;
        const start = Number.isInteger(dest[0]) ? dest[0] : await doc.getPageIndex(dest[0]);
        if (start >= 0 && start < doc.numPages && !result.some((part) => part.start === start))
          result.push({ start, label: entry.title?.trim() || labels[start] });
      } catch {
        /* Ignore broken outline links. */
      }
    }
    result.sort((a, b) => a.start - b.start);
    if (result[0]?.start > 0) result.unshift({ start: 0, label: 'صفحات آغازین' });
    return result.map((part, i) => ({ ...part, end: result[i + 1]?.start ?? doc.numPages }));
  }
  function chapters() {
    return (outline ??= ranges().catch(() => []));
  }
  async function page(index, width, { thumbnail = false, signal } = {}) {
    const source = await doc.getPage(index + 1);
    signal?.throwIfAborted();
    const viewport = source.getViewport({ scale: width / source.getViewport({ scale: 1 }).width });
    const container = document.createElement('div');
    container.className = 'pdf';
    container.dir = 'ltr';
    container.style.width = width + 'px';
    container.style.height = viewport.height + 'px';
    container.style.setProperty('--scale-factor', viewport.scale);
    container.style.setProperty('--total-scale-factor', viewport.scale);
    const canvas = document.createElement('canvas');
    const ratio = Math.min(2, Math.sqrt(10000000 / (width * viewport.height)));
    canvas.width = width * ratio;
    canvas.height = viewport.height * ratio;
    container.append(canvas);
    const render = source.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
    let text;
    const cancel = () => {
      render.cancel();
      text?.cancel();
    };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      await render.promise;
      signal?.throwIfAborted();
      if (thumbnail) return canvas.toDataURL('image/jpeg', 0.84);
      const layer = document.createElement('div');
      layer.className = 'textLayer';
      container.append(layer);
      text = new TextLayer({ textContentSource: source.streamTextContent(), container: layer, viewport });
      await text.render();
      return container;
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
  }
  return {
    title: meta.info?.Title,
    author: meta.info?.Author,
    labels,
    chapters,
    async chapter(index) {
      const entries = await chapters();
      return entries.findLast((part) => part.start <= index) ?? { start: index, end: index + 1, label: labels[index] };
    },
    thumbnail: () => page(0, 260, { thumbnail: true }),
    section: page,
    async text(i) {
      const content = await (await doc.getPage(i + 1)).getTextContent();
      return content.items
        .map((item) => (item.str || '') + (item.hasEOL ? '\n' : ' '))
        .join('')
        .trim();
    },
    dispose: () => task.destroy(),
  };
}

export async function openDocument(file, format) {
  const bytes = await file.arrayBuffer();
  return format === 'PDF' ? pdf(bytes) : epub(bytes);
}
