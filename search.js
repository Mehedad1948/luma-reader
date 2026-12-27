import { normalize, passages, similarity } from './passages.js';
import { prepareTranslationVectors, searchIndex } from './search-translation-client.js';
export function setupSearch({ $, db, hasIndex, current, displayed, minScrollTop, render, textRange, fa }) {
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
    selected = null,
    navigating = false;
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
    $('scope').value = 'part';
    $('searchLanguage').value = 'auto';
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
    const root = displayed();
    if (!root) return;
    if (selected.unitId) {
      const line = root.querySelector(
        '.tr-line[data-unit="' + CSS.escape(selected.unitId) + '"]:not(.untranslated)',
      );
      if (!line) return;
      const range = new Range();
      range.selectNodeContents(line);
      const offset = line.textContent.indexOf(selected.text, selected.offset);
      if (offset >= 0 && line.firstChild?.nodeType === Node.TEXT_NODE) {
        range.setStart(line.firstChild, offset);
        range.setEnd(line.firstChild, offset + selected.text.length);
      }
      CSS.highlights.set('found', new Highlight(range));
      line.scrollIntoView({ block: 'center' });
      const view = $('viewport');
      view.scrollTop = Math.max(minScrollTop(), view.scrollTop);
      return;
    }
    const offsets = [];
    // PDF.js can insert different word breaks in its selectable text layer.
    const normalized = normalize(root.textContent, offsets);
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
    const range = textRange(root, compact[pos], compact[pos + needle.length - 1] + 1);
    if (!range) return;
    CSS.highlights.set('found', new Highlight(range));
    const view = $('viewport');
    const target = view.scrollTop + range.getBoundingClientRect().top - view.getBoundingClientRect().top - 80;
    view.scrollTop = Math.max(minScrollTop(), target);
  }
  function show(hits) {
    const list = document.createDocumentFragment();
    const { source } = current();
    for (const hit of hits.slice(0, pageCount)) {
      const row = document.createElement('button');
      row.className = 'result';
      row.classList.toggle(
        'selected',
        selected?.part === hit.part && selected?.offset === hit.offset && selected?.unitId === hit.unitId,
      );
      const label = document.createElement('strong');
      label.dir = 'auto';
      label.textContent = source.labels[hit.part];
      const language = document.createElement('small');
      language.textContent = hit.unitId ? 'ترجمهٔ فارسی' : 'متن اصلی';
      const excerpt = document.createElement('span');
      excerpt.dir = 'auto';
      const text = texts.get(hit.part);
      if (semantic) {
        excerpt.textContent = hit.text.slice(0, 200) + (hit.text.length > 200 ? '…' : '');
      } else {
        const mark = document.createElement('mark');
        let context = text;
        let start = hit.offset;
        let end = hit.offset + hit.text.length;
        if (hit.unitId) {
          context = hit.text;
          const positions = [];
          const needle = normalize(input.value);
          const match = normalize(context, positions).indexOf(needle);
          if (match < 0 || !needle) continue;
          start = positions[match];
          end = positions[match + needle.length - 1] + 1;
        }
        mark.textContent = context.slice(start, end);
        excerpt.append(
          (start > 40 ? '…' : '') + context.slice(Math.max(0, start - 40), start),
          mark,
          context.slice(end, end + 88) + (end + 88 < context.length ? '…' : ''),
        );
      }
      row.append(label, excerpt, language);
      row.onclick = async () => {
        const selection = {
          ...hit,
          start: hit.unitId ? 0 : normalize(text.slice(0, hit.offset)).replaceAll(' ', '').length,
        };
        navigating = true;
        const before = revision;
        try {
          await render(hit.part, hit.unitId ? 'fa' : 'source');
          if (before !== revision) return;
          selected = selection;
          results.querySelector('.selected')?.classList.remove('selected');
          row.classList.add('selected');
          locate();
        } finally {
          navigating = false;
        }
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
    let language = $('searchLanguage').value;
    if (language === 'auto') {
      const mode = $('languageMode').value;
      language = mode === 'both' ? 'both' : mode === 'fa' ? 'fa' : 'source';
    }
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
      if (language !== 'source') {
        const request = { id: active.id, start: range.start, end: range.end, reader: true };
        if (semantic) {
          status.textContent = 'در حال آماده‌سازی بندهای فارسی…';
          await prepareTranslationVectors(
            request,
            embed,
            () => run !== revision,
            (done) => {
              status.textContent = 'در حال آماده‌سازی بندهای فارسی · ' + fa(done);
            },
          );
        }
        if (run !== revision) return;
        const translated = await searchIndex({
          action: 'searchTranslations',
          ...request,
          query: input.value.trim(),
          vector,
        });
        if (run !== revision) return;
        hits.push(...translated.map((hit) => ({ ...hit, part: hit.section - 1 })));
        if (!hits.length && language === 'fa') {
          const statusText = document.createTextNode('در ترجمهٔ این محدوده نتیجه‌ای پیدا نشد. ');
          const fallback = document.createElement('button');
          fallback.type = 'button';
          fallback.textContent = 'جست‌وجو در متن اصلی';
          fallback.onclick = () => {
            $('searchLanguage').value = 'source';
            search();
          };
          status.replaceChildren(statusText, fallback);
          return;
        }
        hasText = hits.length > 0;
      }
      if (language !== 'fa')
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
                hits.push({
                  part,
                  offset,
                  text: text.slice(offset, positions[pos + query.length - 1] + 1),
                });
              }
            }
          } else if (text.trim()) {
            const chunks = passages(text);
            const cacheKey = active.id + ':e5-v1:' + part;
            const indexed = hasIndex(active.id)
              ? (await window.luma.index({ action: 'vectors', id: active.id, part })).value || []
              : [];
            const cached =
              indexed.length === chunks.length
                ? []
                : (await db.get('vectors', cacheKey).catch(() => null)) || [];
            const vectors = indexed.length >= cached.length ? indexed : cached;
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
      if (language === 'both') {
        const translated = hits.filter((hit) => hit.unitId);
        for (let i = hits.length - 1; i >= 0; i--) {
          const hit = hits[i];
          if (
            !hit.unitId &&
            translated.some(
              (fa) =>
                fa.part === hit.part &&
                (fa.score ?? 1) >= (hit.score ?? 1) - 0.02 &&
                fa.sourceHint.length >= 24 &&
                normalize(hit.text).includes(fa.sourceHint),
            )
          )
            hits.splice(i, 1);
        }
      }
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
  $('clearBookQuery').onclick = () => {
    input.value = '';
    input.oninput();
    input.focus();
  };
  $('scope').onchange = $('searchLanguage').onchange = () => search();
  $('languageMode').addEventListener('change', () => {
    if (
      $('searchLanguage').value === 'auto' &&
      !$('findPane').hidden &&
      !$('sidebar').hidden &&
      input.value.trim()
    )
      search();
  });
  mode(false);
  return {
    reset,
    locate,
    async reveal(hit) {
      const { active, source } = current();
      if (hit.unitId) {
        selected = { ...hit, part: hit.section - 1 };
        locate();
        return;
      }
      const raw = await source.text(hit.section - 1);
      if (current().active !== active) return;
      selected = {
        text: hit.text,
        part: hit.section - 1,
        start: normalize(raw.slice(0, hit.offset)).replaceAll(' ', '').length,
      };
      locate();
    },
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
      if (!navigating && $('scope').value === 'part') {
        if (semantic || $('findPane').hidden || $('sidebar').hidden) input.oninput();
        else search();
      }
    },
  };
}
