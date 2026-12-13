// Track offsets while folding Persian spelling and whitespace for precise highlights.
function normalize(text, positions) {
  let key = '';
  for (let i = 0; i < text.length; i++) {
    let ch = text[i];
    if (/[\u064b-\u065fـ]/.test(ch)) continue;
    if (/[\s\u200c]/.test(ch)) {
      if (!key || key.endsWith(' ')) continue;
      ch = ' ';
    } else if (/[يى]/.test(ch)) ch = 'ی';
    else if (ch === 'ك') ch = 'ک';
    else if (/[أإآ]/.test(ch)) ch = 'ا';
    else if (/[۰-۹٠-٩]/.test(ch)) ch = String(ch.charCodeAt(0) & 15);
    else ch = ch.toLowerCase();
    positions?.push(i);
    key += ch;
  }
  return key.trimEnd();
}

function passages(text) {
  const pieces = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + 680);
    if (end < text.length) {
      const boundary = Math.max(
        text.lastIndexOf('\n', end - 1),
        text.lastIndexOf('. ', end - 1),
        text.lastIndexOf('؟', end - 1),
      );
      const space = text.lastIndexOf(' ', end);
      if (boundary > start + 290) end = boundary + 1;
      else if (space > start + 300) end = space;
    }
    const passage = text.slice(start, end).trim();
    if (passage) pieces.push({ text: passage, offset: text.indexOf(passage, start) });
    start = end;
  }
  return pieces;
}

function similarity(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

export function setupSearch({ $, db, current, render, textRange, fa }) {
  const input = $('bookQuery'),
    results = $('matches'),
    status = $('searchStatus'),
    progress = $('indexProgress');
  let semantic = false,
    revision = 0,
    timer,
    worker,
    pending,
    pageCount = 0,
    selected = null;
  const texts = new Map();
  function stop() {
    revision++;
    clearTimeout(timer);
    if (pending) {
      pending();
      pending = null;
      worker?.terminate();
      worker = null;
    }
    $('stopSearch').hidden = progress.hidden = true;
  }
  function reset() {
    stop();
    worker?.terminate();
    worker = null;
    texts.clear();
    results.replaceChildren();
    selected = null;
    input.value = '';
    $('scope').value = 'book';
    mode(false);
  }
  function embed(batch) {
    worker ??= new Worker(new URL('embedding.js', location.href), { type: 'module' });
    return new Promise((resolve, reject) => {
      pending = () => reject(Error('Cancelled'));
      function fail() {
        pending = null;
        worker.terminate();
        worker = null;
        reject(Error('مدل محلی بارگذاری نشد. جست‌وجوی دقیق در دسترس است.'));
      }
      worker.onerror = fail;
      worker.onmessage = ({ data }) => {
        if (data.error) return fail();
        pending = null;
        resolve(data.vectors);
      };
      worker.postMessage(batch);
    });
  }
  function locate() {
    CSS.highlights.delete('found');
    const { active } = current();
    if (!selected || active?.position !== selected.part) return;
    const displayed = $('page').textContent;
    const offsets = [];
    // PDF.js can insert different word breaks in its selectable text layer.
    const normalized = normalize(displayed, offsets);
    const compact = [];
    let key = '';
    for (let i = 0; i < normalized.length; i++) {
      if (normalized[i] !== ' ') {
        key += normalized[i];
        compact.push(offsets[i]);
      }
    }
    const needle = normalize(selected.text).replaceAll(' ', '');
    const pos = key.indexOf(needle, selected.start);
    if (pos < 0 || !needle) return;
    const range = textRange(compact[pos], compact[pos + needle.length - 1] + 1);
    if (!range) return;
    CSS.highlights.set('found', new Highlight(range));
    const view = $('viewport');
    view.scrollTop += range.getBoundingClientRect().top - view.getBoundingClientRect().top - 80;
  }
  function show(hits) {
    const list = document.createDocumentFragment();
    const { source } = current();
    for (const hit of hits.slice(0, pageCount)) {
      const row = document.createElement('button');
      row.className = 'result';
      row.classList.toggle('selected', selected?.part === hit.part && selected?.offset === hit.offset);
      const label = document.createElement('strong');
      label.dir = 'auto';
      label.textContent = source.labels[hit.part];
      const excerpt = document.createElement('span');
      excerpt.dir = 'auto';
      const text = texts.get(hit.part);
      if (semantic) {
        excerpt.textContent = hit.text.slice(0, 200) + (hit.text.length > 200 ? '…' : '');
      } else {
        const mark = document.createElement('mark');
        mark.textContent = hit.text;
        const end = hit.offset + hit.text.length;
        excerpt.append(
          (hit.offset > 40 ? '…' : '') + text.slice(Math.max(0, hit.offset - 40), hit.offset),
          mark,
          text.slice(end, end + 88) + (end + 88 < text.length ? '…' : ''),
        );
      }
      row.append(label, excerpt);
      row.onclick = async () => {
        selected = { ...hit, start: normalize(text.slice(0, hit.offset)).replaceAll(' ', '').length };
        results.querySelector('.selected')?.classList.remove('selected');
        row.classList.add('selected');
        await render(hit.part);
      };
      list.append(row);
    }
    if (hits.length > pageCount) {
      const more = document.createElement('button');
      more.textContent = 'نمایش بیشتر';
      more.onclick = () => {
        pageCount += 30;
        show(hits);
      };
      list.append(more);
    }
    results.replaceChildren(list);
  }
  async function search() {
    stop();
    const run = revision;
    const { active, source } = current();
    const query = normalize(input.value);
    selected = null;
    results.replaceChildren();
    CSS.highlights.delete('found');
    if (!query || !active) return hint();
    const start = active.position;
    pageCount = 30;
    status.textContent = semantic ? 'آماده‌سازی مدل روی این دستگاه…' : 'در حال جست‌وجو…';
    $('stopSearch').hidden = false;
    const hits = [];
    let missing = 0,
      hasText = false,
      saved = true;
    try {
      const chapter = $('scope').value === 'part';
      const range = chapter
        ? (await source.chapter?.(start)) || { start, end: start + 1 }
        : { start: 0, end: active.count };
      if (run !== revision) return;
      const order = Array.from({ length: range.end - range.start }, (_, i) => range.start + i);
      if (semantic) order.unshift(...order.splice(order.indexOf(start), 1));
      const [vector] = semantic ? await embed(['query: ' + input.value.trim()]) : [];
      if (run !== revision) return;
      progress.hidden = !semantic;
      progress.max = order.length;
      progress.value = 0;
      let lastPaint = 0;
      for (const [index, part] of order.entries()) {
        if (run !== revision) return;
        let text = texts.get(part);
        if (text === undefined) {
          try {
            text = await source.text(part);
          } catch {
            missing++;
            continue;
          }
          if (run !== revision) return;
          texts.set(part, text);
        }
        if (text.trim()) hasText = true;
        if (!semantic) {
          const key = normalize(text);
          if (key.includes(query)) {
            const positions = [];
            normalize(text, positions);
            for (
              let pos = key.indexOf(query);
              pos >= 0 && hits.length < 1000;
              pos = key.indexOf(query, pos + query.length)
            ) {
              const offset = positions[pos];
              hits.push({ part, offset, text: text.slice(offset, positions[pos + query.length - 1] + 1) });
            }
          }
        } else if (text.trim()) {
          const chunks = passages(text);
          const cacheKey = active.id + ':e5-v1:' + part;
          const vectors = (await db.get('vectors', cacheKey).catch(() => null)) || [];
          if (run !== revision) return;
          let cursor = 0;
          while (cursor < chunks.length) {
            if (cursor >= vectors.length) {
              const batch = chunks.slice(cursor, cursor + 4).map((chunk) => 'passage: ' + chunk.text);
              const encoded = await embed(batch);
              if (run !== revision) return;
              vectors.push(...encoded);
              if (vectors.length % 16 === 0 || vectors.length === chunks.length)
                await db.put('vectors', vectors, cacheKey).catch(() => {
                  saved = false;
                });
              if (run !== revision) return;
            }
            while (cursor < vectors.length && cursor < chunks.length) {
              const chunk = chunks[cursor];
              const score = similarity(vector, vectors[cursor]);
              hits.push({ ...chunk, part, score });
              cursor++;
            }
            hits.sort((a, b) => b.score - a.score);
            hits.length = Math.min(20, hits.length);
            progress.value = index + cursor / chunks.length;
            status.textContent =
              'بررسی روی دستگاه · ' + fa(Math.floor((100 * progress.value) / order.length)) + '٪';
            if (performance.now() - lastPaint > 450) {
              show(hits);
              lastPaint = performance.now();
            }
          }
        }
        if (index % 6 === 5) await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (run !== revision) return;
      show(hits);
      status.textContent = !hasText
        ? 'این محدوده متن قابل جست‌وجو ندارد.'
        : !hits.length
          ? 'نتیجه‌ای پیدا نشد.'
          : semantic
            ? 'نزدیک‌ترین بخش‌ها به ترتیب ارتباط'
            : fa(hits.length) + ' نتیجه' + (hits.length === 1000 ? ' نخست' : '');
      if (missing) status.textContent += ' · ' + fa(missing) + ' بخش خوانده نشد.';
      if (!saved) status.textContent += ' · فضای ذخیرهٔ نمایه کافی نیست.';
    } catch (error) {
      if (run === revision) status.textContent = error.message;
    } finally {
      if (run === revision) $('stopSearch').hidden = progress.hidden = true;
    }
  }
  function hint() {
    status.textContent = semantic
      ? 'موضوع یا پرسشتان را بنویسید و Enter بزنید. نمایهٔ جست‌وجو روی دستگاه ساخته می‌شود.'
      : '';
  }
  function mode(value) {
    semantic = value;
    $('semantic').setAttribute('aria-pressed', String(value));
    $('exact').setAttribute('aria-pressed', String(!value));
    input.placeholder = value ? 'دربارهٔ چه می‌خواهید بخوانید؟' : 'واژه یا عبارت…';
    input.oninput();
  }
  $('semantic').onclick = () => {
    mode(true);
    input.focus();
  };
  $('exact').onclick = () => {
    mode(false);
    input.focus();
  };
  $('stopSearch').onclick = () => {
    stop();
    status.textContent = 'جست‌وجو متوقف شد. برای ادامه Enter بزنید.';
  };
  $('lookup').onsubmit = (e) => {
    e.preventDefault();
    search();
  };
  input.oninput = () => {
    stop();
    selected = null;
    CSS.highlights.delete('found');
    results.replaceChildren();
    hint();
    if (!semantic && input.value.trim()) timer = setTimeout(search, 230);
  };
  $('scope').onchange = () => search();
  mode(false);
  return {
    reset,
    locate,
    hide() {
      if (!$('stopSearch').hidden) $('stopSearch').click();
      else stop();
      CSS.highlights.delete('found');
    },
    open() {
      if (!semantic && input.value && !results.childNodes.length) search();
      input.focus();
    },
    partChanged() {
      if ($('scope').value === 'part') {
        if (semantic || $('findPane').hidden || $('sidebar').hidden) input.oninput();
        else search();
      }
    },
  };
}
