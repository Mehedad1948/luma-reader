import { preparePage, translation } from './translation-source.js';
import { prepareTranslationVectors, searchLanguage } from './search-translation-client.js';
import { setupPreferences } from './preferences.js';
import { openDocument } from './books.js';
import { normalize, passages } from './passages.js';
import { markdown } from './assistant.js';

async function call(promise) {
  const result = await promise;
  if (!result || result.error) throw Error(result?.error || 'عملیات انجام نشد.');
  return result.value;
}
const index = (request) => call(window.luma.index(request));
const guard =
  (notify, action) =>
  async (...args) => {
    try {
      await action(...args);
    } catch (e) {
      notify(e.message);
    }
  };

// One inference worker for background indexing and interactive library searches.
// Queue a single short batch at a time, then release the model after inactivity.
function encoder() {
  let worker,
    tail = Promise.resolve(),
    timer;
  return (batch) => {
    const task = tail.then(
      () =>
        new Promise((resolve, reject) => {
          clearTimeout(timer);
          worker ??= new Worker(new URL('embedding.js', location.href), { type: 'module' });
          function fail() {
            worker.terminate();
            worker = null;
            reject(Error('مدل محلی باز نشد. دوباره تلاش کنید یا جست‌وجوی دقیق را انتخاب کنید.'));
          }
          worker.onerror = fail;
          worker.onmessage = ({ data }) => {
            if (data.error) return fail();
            timer = setTimeout(() => {
              worker?.terminate();
              worker = null;
            }, 60000);
            resolve(data.vectors);
          };
          worker.postMessage(batch);
        }),
    );
    tail = task.catch(() => {});
    return task;
  };
}

export function setupResearch({ $, db, books, read, assistant, node, notify, fa, searchKey }) {
  let state = { items: [], paused: 0, enabled: 0, bytes: 0 },
    running = false,
    current,
    initialized = false,
    config;
  const failed = new Set(),
    removing = new Set(),
    rows = new Map();
  const item = (id) => state.items.find((i) => i.id === id);
  const book = (id) => books.find((b) => b.id === id);
  const embed = encoder(),
    safe = (action) => guard(notify, action);
  const prefs = setupPreferences({
    $,
    node,
    notify,
    assistant,
    index,
    refresh,
    drawRows,
    providers: safe(providers),
  });
  function hide() {
    prefs.exit('shelfView');
  }
  function find() {
    prefs.exit('research');
    $('researchScroll').scrollTop = 0;
    $('researchQuery').focus();
  }
  function open(b) {
    if (!b) return find();
    if (item(b.id)?.pieces) {
      find();
      $('searchSource').value = b.id;
      clearHits();
    } else prefs.settings('sources', b.title);
  }
  $('openResearch').onclick = find;
  $('goFind').onclick = find;
  $('sourceFilter').oninput = $('sourceMode').onchange = drawRows;

  function refresh() {
    const available = state.items.filter((i) => i.pieces && book(i.id));
    const selected = $('searchSource').value;
    $('searchSource').replaceChildren(
      new Option('همهٔ منابع (' + fa(available.length) + ')', ''),
      ...available.map((i) => new Option(book(i.id).title, i.id)),
    );
    if (available.some((i) => i.id === selected)) $('searchSource').value = selected;
    const complete = available.filter((i) => i.done === book(i.id).count).length;
    $('indexCount').textContent = fa(complete) + ' کتاب آمادهٔ پژوهش';
    $('pauseIndex').hidden = !state.items.some((i) => i.done < book(i.id)?.count);
    $('pauseIndex').textContent = state.paused ? 'ادامهٔ آماده‌سازی' : 'مکث';
    $('dbSize').textContent =
      fa(state.items.reduce((s, i) => s + i.pieces, 0)) +
      ' قطعه • ' +
      fa(Math.ceil((state.bytes / 1024 / 1024) * 10) / 10) +
      ' مگابایت روی دیسک';
    $('enableAgents').checked = !!state.enabled;
    $('accessState').textContent = state.enabled ? 'روشن' : 'خاموش';
    const shared = state.items.filter((i) => i.shared).length;
    $('grants').textContent = fa(shared) + ' کتاب مجاز' + (!state.enabled ? ' • دسترسی بسته است' : '');
    $('checkMcp').disabled = !state.enabled || testing;
    if (!state.enabled) $('testResult').textContent = 'برای آزمایش، دسترسی را روشن کنید.';
    else if (!$('testResult').dataset.tested)
      $('testResult').textContent = 'اتصال، فهرست کتاب‌های مجاز و اجرای مدل جست‌وجو را بررسی کنید.';
    if (!$('excerpts').childElementCount && !searching)
      $('researchStatus').textContent = available.length
        ? 'با پرسش فارسی، متن انگلیسی را هم جست‌وجو کنید.'
        : 'برای شروع، یک کتاب را برای جست‌وجوی آفلاین آماده کنید.';
    $('runQuery').disabled = !available.length || searching;
    $('moreSources').hidden = !!available.length;
    $('goFind').disabled = !available.length;
  }
  async function change(request) {
    state = await index(request);
    if (
      request.action === 'grant' ||
      (request.action === 'settings' && request.key === 'enabled') ||
      request.action === 'remove'
    )
      delete $('testResult').dataset.tested;
    refresh();
  }
  async function sync(id, kind) {
    const b = book(id);
    if (!b || !item(id)?.shared || !item(id)[kind]) return;
    try {
      const entries =
        kind === 'highlights'
          ? (b.notes || []).map((n) => ({ start: n.part, end: n.part + 1, text: n.text }))
          : (await assistant.summaries(id))
              .filter((e) => !e.record.partial)
              .map((e) => ({ start: e.start, end: e.end, text: e.record.text }));
      await index({ action: 'extras', id, kind, entries });
    } catch {
      notify('همگام‌سازی دسترسی به یادداشت‌ها انجام نشد.');
    }
  }

  function tick(label, checked, action) {
    const wrap = node('label', 'r-check'),
      input = node('input');
    input.type = 'checkbox';
    input.checked = !!checked;
    input.onchange = safe(async () => {
      input.disabled = true;
      try {
        await action(input.checked);
      } catch (e) {
        input.checked = !input.checked;
        throw e;
      } finally {
        input.disabled = false;
      }
    });
    wrap.append(input, label);
    return wrap;
  }
  function control(label, action, style = 'tint') {
    const button = node('button', style, label);
    button.onclick = safe(async () => {
      button.disabled = true;
      try {
        await action();
      } finally {
        button.disabled = false;
      }
    });
    return button;
  }
  function progress(b) {
    const row = rows.get(b.id),
      i = item(b.id);
    if (!row || !i) return;
    const { info, meter } = row;
    const active = current?.id === b.id;
    const extra = active ? current.fraction : 0;
    const ready = i.done === b.count;
    const label = failed.has(b.id)
      ? 'اشکال در آماده‌سازی'
      : ready
        ? i.pieces
          ? 'آماده'
          : 'بدون متن قابل جست‌وجو'
        : state.paused
          ? 'متوقف'
          : active
            ? 'در حال آماده‌سازی'
            : 'در صف';
    info.textContent =
      label +
      ' · ' +
      fa(i.done) +
      ' از ' +
      fa(b.count) +
      (b.format === 'PDF' ? ' صفحه' : ' بخش') +
      ' · ' +
      fa(i.pieces) +
      ' قطعه';
    meter.hidden = ready;
    meter.max = b.count;
    meter.value = i.done + extra;
  }
  // Backfill source units independently of embeddings, including books indexed before v0.6.
  const sourceJobs = new Map();
  function prepareTranslations(b) {
    const id = b.id;
    if (sourceJobs.has(id)) return;
    const job = Symbol();
    sourceJobs.set(id, job);
    const valid = () => sourceJobs.get(id) === job && item(id)?.translations && item(id)?.shared;
    const report = (message) => {
      const el = rows.get(id)?.el.querySelector('.translation-state');
      if (el) el.textContent = message;
    };
    (async () => {
      let doc;
      try {
        const prepared = new Set(await translation(id, 'available'));
        if (prepared.size < b.count && valid()) {
          doc = await openDocument(await db.get('files', id), b.format);
          for (let part = 0; part < b.count; part++) {
            if (!valid()) return;
            if (prepared.has(part)) continue;
            report('آماده‌سازی متن برای ترجمه · ' + fa(part + 1) + ' از ' + fa(b.count));
            await preparePage(b, doc, part, true);
            if (part % 5 === 4) await new Promise((r) => setTimeout(r, 10));
          }
        }
        if (valid())
          report(
            'متن آماده است. ایجنت می‌تواند واژه‌نامه و ترجمه‌ها را بخواند و بندهای خالی را ترجمه کند.',
          );
      } catch {
        if (valid()) report('آماده‌سازی ناتمام ماند. برای ادامه، دسترسی ترجمه را خاموش و روشن کنید.');
      } finally {
        if (sourceJobs.get(id) === job) sourceJobs.delete(id);
        if (doc) await doc.dispose();
      }
    })().catch(() => notify('آماده‌سازی متن کامل نشد.'));
  }
  function drawRow(b) {
    const row = rows.get(b.id);
    if (!row) return;
    const i = item(b.id),
      id = b.id;
    const top = node('div', 'r-title'),
      cover = node('img'),
      description = node('span'),
      title = node('strong', '', b.title);
    cover.alt = '';
    cover.loading = 'lazy';
    cover.src = b.cover;
    title.dir = 'auto';
    title.title = b.title;
    row.info = node('small', '', b.format + ' · ' + fa(b.count) + (b.format === 'PDF' ? ' صفحه' : ' بخش'));
    row.meter = node('progress');
    row.meter.hidden = true;
    row.meter.setAttribute('aria-label', b.title);
    description.append(title, row.info, row.meter);
    top.append(cover, description);
    row.el.replaceChildren(top);
    if (!i) {
      top.append(
        control('آماده‌سازی', async () => {
          await change({
            action: 'add',
            id,
            title: b.title.slice(0, 2048),
            author: b.author.slice(0, 2048),
            format: b.format,
            total: b.count,
          });
          drawRow(b);
          pump();
        }),
      );
      return;
    }
    progress(b);
    if (failed.has(id))
      top.append(
        control('تلاش دوباره', () => {
          failed.delete(id);
          drawRow(b);
          pump();
        }),
      );
    else if (i.pieces)
      top.append(
        control(
          'جست‌وجو',
          () => {
            find();
            $('searchSource').value = id;
            clearHits();
          },
          'tint search-again',
        ),
      );
    const grants = node('div', 'r-grants');
    function permission(key, label) {
      const el = tick(label, i[key], async (value) => {
        if (
          key === 'translations' &&
          value &&
          !window.confirm(
            'اجازه می‌دهید ایجنت‌های متصل، متن و واژه‌نامه و ترجمه‌های این کتاب را بخوانند و برای بندهای خالی ترجمه ذخیره کنند؟ ترجمه‌های قبلی قابل بازنویسی نیستند.',
          )
        ) {
          el.firstChild.checked = false;
          return;
        }
        await change({ action: 'grant', id, key, value });
        if (!item(id)?.translations) sourceJobs.delete(id);
        if (key === 'shared' && $('sourceMode').value !== 'all') drawRows();
        else drawRow(b);
        if (key === 'translations' && value) prepareTranslations(b);
        else if (value && key !== 'shared') await sync(id, key);
      });
      el.firstChild.dataset.grant = key;
      return el;
    }
    grants.append(permission('shared', 'اجازه به ایجنت‌ها'));
    if (i.shared)
      grants.append(
        permission('highlights', 'هایلایت‌ها'),
        permission('summaries', 'خلاصه‌ها'),
        permission('translations', 'خواندن و افزودن ترجمه'),
      );
    const forget = control(
      'حذف نمایه',
      async () => {
        if (
          !window.confirm(
            'نمایه و دسترسی ایجنت‌ها برای «' + b.title + '» حذف شود؟ کتاب و یادداشت‌ها می‌مانند.',
          )
        )
          return;
        await remove(id);
        await db.delete('vectors', IDBKeyRange.bound(id + ':', id + ':\uffff'));
      },
      'danger',
    );
    grants.append(forget);
    row.el.append(grants);
    if (i.translations)
      row.el.append(
        node(
          'p',
          'hint translation-state',
          sourceJobs.has(id) ? 'در حال آماده‌سازی متن…' : 'ایجنت می‌تواند ترجمهٔ بندهای خالی را ذخیره کند.',
        ),
      );
  }
  function drawRows() {
    rows.clear();
    const filter = searchKey($('sourceFilter').value);
    const list = document.createDocumentFragment();
    for (const b of [...books].sort((a, b) => b.added - a.added)) {
      if (!searchKey(b.title + ' ' + b.author).includes(filter)) continue;
      const mode = $('sourceMode').value;
      if (mode !== 'all' && !!item(b.id)?.shared !== (mode === 'shared')) continue;
      const el = node('div', 'r-source');
      el.dataset.id = b.id;
      rows.set(b.id, { el });
      drawRow(b);
      list.append(el);
    }
    if (!rows.size)
      list.append(node('p', 'hint', books.length ? 'کتابی پیدا نشد.' : 'از کتابخانه یک کتاب اضافه کنید.'));
    $('sourceRows').replaceChildren(list);
  }
  async function remove(id, deleteBook = false) {
    sourceJobs.delete(id);
    removing.add(id);
    if (current?.id === id) current.cancelled = true;
    try {
      await change({ action: 'remove', id, deleteBook });
      failed.delete(id);
      clearHits();
      if (book(id)) drawRows();
    } finally {
      removing.delete(id);
    }
  }
  $('pauseIndex').onclick = safe(async () => {
    await change({ action: 'settings', key: 'paused', value: !state.paused });
    for (const b of books) progress(b);
    pump();
  });

  async function prepare(b, job) {
    const id = b.id;
    const valid = () => !job.cancelled && !state.paused && item(id) && !removing.has(id);
    const doc = await openDocument(await db.get('files', id), b.format);
    try {
      for (let part = item(id)?.done; valid() && part < b.count; part++) {
        const pieces = passages(await doc.text(part));
        const chapter = await doc.chapter?.(part);
        const cacheKey = id + ':e5-v1:' + part;
        const cached = (await db.get('vectors', cacheKey)) || [];
        if (!valid()) return;
        let cursor = item(id).cursor;
        do {
          if (!valid()) return;
          const batch = pieces.slice(
            cursor,
            cursor + (cursor < cached.length ? Math.min(24, cached.length - cursor) : 4),
          );
          const vectors =
            cursor < cached.length
              ? cached.slice(cursor, cursor + batch.length)
              : batch.length
                ? await embed(batch.map((p) => 'passage: ' + p.text))
                : [];
          if (!valid()) return;
          batch.forEach((p, i) => (p.vector = vectors[i]));
          const last = cursor + batch.length >= pieces.length;
          const info = await index({
            action: 'batch',
            id,
            part,
            cursor,
            last,
            batch,
            label: doc.labels[part].slice(0, 2048),
            first: chapter?.start ?? part,
            chapter: (chapter?.label || doc.labels[part]).slice(0, 2048),
          });
          if (!item(id) || job.cancelled) return;
          const first = !item(id).pieces && info.pieces;
          Object.assign(item(id), info);
          cursor += batch.length;
          job.fraction = last ? 0 : cursor / pieces.length;
          if (first) {
            drawRow(b);
            refresh();
          } else progress(b);
          if (last && cached.length) await db.delete('vectors', cacheKey);
          if (batch.length && !cached.length) await new Promise((resolve) => setTimeout(resolve, 12));
        } while (cursor < pieces.length);
      }
    } finally {
      await doc.dispose();
    }
  }
  async function pump() {
    if (running || !initialized) return;
    running = true;
    try {
      while (!state.paused) {
        const next = state.items.find(
          (i) => !failed.has(i.id) && !removing.has(i.id) && i.done < book(i.id)?.count,
        );
        if (!next) break;
        const b = book(next.id);
        current = { id: b.id, fraction: 0 };
        progress(b);
        try {
          await prepare(b, current);
        } catch {
          if (!current.cancelled) {
            failed.add(b.id);
            notify('آماده‌سازی «' + b.title + '» کامل نشد. از بخش منابع دوباره تلاش کنید.');
          }
        }
        current = null;
        await change({ action: 'status' });
        drawRow(b);
      }
    } catch (e) {
      notify(e.message);
    } finally {
      running = false;
    }
  }
  let testing = false,
    searching = false,
    revision = 0,
    asking = false,
    hits = [],
    question = '';
  function clearHits() {
    revision++;
    $('excerpts').replaceChildren();
    $('askBar').hidden = true;
    $('groundedAnswer').replaceChildren();
    $('researchStatus').textContent = '';
    hits = [];
    if (asking) window.luma.stop();
  }
  $('researchQuery').oninput =
    $('researchMode').onchange =
    $('researchLanguage').onchange =
    $('searchSource').onchange =
      clearHits;
  function selection() {
    return [...$('excerpts').querySelectorAll('input:checked')].map((el) => Number(el.value));
  }
  function updateAsk() {
    const count = selection().length,
      service = $('askService').value;
    $('askService').hidden = !service;
    $('askService').disabled = asking;
    $('ask').disabled = !asking && !!service && !count;
    $('ask').textContent = asking ? 'توقف' : service ? 'دریافت پاسخ' : 'اتصال هوش مصنوعی';
    $('askHint').textContent = !service
      ? 'برای دریافت پاسخ، ابتدا سرویس دلخواهتان را متصل کنید. جست‌وجو بدون کلید کار می‌کند.'
      : asking
        ? 'در حال دریافت پاسخ…'
        : 'فقط با زدن «دریافت پاسخ»، پرسش و ' +
          fa(count) +
          ' قطعهٔ انتخابی همراه نام کتاب و فصل به ' +
          service +
          ' ارسال می‌شوند.';
  }
  async function providers() {
    const services = (await call(window.luma.services())).filter((s) => s.connected);
    const previous = $('askService').value || localStorage.engine;
    $('askService').replaceChildren(...services.map((s) => new Option(s.id, s.id)));
    if (services.some((s) => s.id === previous)) $('askService').value = previous;
    updateAsk();
  }
  $('askService').onchange = updateAsk;

  $('ask').onclick = safe(async () => {
    if (asking) return window.luma.stop();
    const provider = $('askService').value;
    if (!provider) return $('manage').click();
    const version = revision;
    const sources = selection().map((i) => {
      const hit = hits[i];
      return {
        number: i + 1,
        title: hit.title.slice(0, 320),
        chapter: hit.chapter.slice(0, 160),
        page: hit.page,
        language: hit.language,
        text: hit.text,
      };
    });
    asking = true;
    $('excerpts')
      .querySelectorAll('input')
      .forEach((el) => (el.disabled = true));
    updateAsk();
    $('groundedAnswer').replaceChildren();
    try {
      const answer = await call(
        window.luma.generate(provider, 'ask', JSON.stringify({ question, sources })),
      );
      if (version === revision) {
        const panel = $('groundedAnswer');
        panel.innerHTML = markdown.render(answer);
        const links = node('div', 'r-citations');
        for (const source of sources) {
          const link = control('منبع ' + fa(source.number), () => {
            const row = $('excerpts').children[source.number - 1];
            row.scrollIntoView({ block: 'center' });
            row.focus({ preventScroll: true });
          });
          link.title = source.title + ' • ' + source.chapter;
          links.append(link);
        }
        panel.append(links);
      }
    } finally {
      asking = false;
      updateAsk();
      $('excerpts')
        .querySelectorAll('input')
        .forEach((el) => (el.disabled = false));
    }
  });
  function showHit(hit, i) {
    const row = node('article', 'r-box r-hit'),
      header = node('div', 'r-line'),
      title = node('strong', '', hit.title);
    title.dir = 'auto';
    const checkbox = tick('منبع ' + fa(i + 1), i < 3, () => {
      $('groundedAnswer').replaceChildren();
      updateAsk();
    });
    checkbox.firstChild.value = String(i);
    header.append(checkbox, title);
    row.tabIndex = -1;
    const body = node('p', '', hit.text);
    const positions = [],
      term = normalize(question);
    const pos = normalize(hit.text, positions).indexOf(term);
    if (term && pos >= 0) {
      const start = positions[pos],
        end = positions[pos + term.length - 1] + 1;
      body.replaceChildren(
        hit.text.slice(0, start),
        node('mark', '', hit.text.slice(start, end)),
        hit.text.slice(end),
      );
    }
    body.dir = 'auto';
    const line = node('div', 'r-line'),
      label = node(
        'small',
        '',
        hit.chapter +
          (hit.page && hit.chapter !== 'صفحهٔ ' + fa(hit.page) ? ' · صفحهٔ ' + fa(hit.page) : '') +
          ' · قطعهٔ ' +
          fa(hit.passage) +
          (hit.language === 'fa' ? ' · ترجمهٔ فارسی' : ' · متن اصلی'),
      );
    label.dir = 'auto';
    line.append(
      label,
      control('مشاهده در کتاب', () => read(book(hit.bookId), hit)),
    );
    row.append(header, body, line);
    return row;
  }
  $('researchForm').onsubmit = safe(async (e) => {
    e.preventDefault();
    question = $('researchQuery').value.trim();
    if (searching || !question) return;
    clearHits();
    const version = revision;
    searching = true;
    $('runQuery').disabled = true;
    $('researchStatus').textContent = 'در حال جست‌وجو روی دستگاه…';
    try {
      const id = $('searchSource').value;
      const vector =
        $('researchMode').value === 'hybrid' ? (await embed(['query: ' + question]))[0] : undefined;
      const language = searchLanguage($('researchLanguage').value, question);
      if (vector && language !== 'source') {
        await prepareTranslationVectors(
          { id },
          embed,
          () => revision !== version,
          (done) => {
            $('researchStatus').textContent = 'در حال آماده‌سازی بندهای فارسی · ' + fa(done);
          },
        );
      }
      if (revision !== version) return;
      const results = await index({ action: 'search', query: question, id, vector, language });
      if (revision !== version) return;
      hits = results;
      const partial = state.items.some((i) => (!id || id === i.id) && i.done < book(i.id)?.count);
      $('researchStatus').textContent =
        (hits.length
          ? fa(hits.length) + ' نتیجه از ' + fa(new Set(hits.map((h) => h.bookId)).size) + ' کتاب'
          : 'نتیجه‌ای پیدا نشد.') + (partial ? ' · فقط بخش‌های آماده بررسی شدند.' : '');
      $('excerpts').replaceChildren(...hits.map(showHit));
      if (hits.length) {
        await providers();
        if (revision === version) $('askBar').hidden = false;
      }
    } catch (error) {
      if (revision === version) $('researchStatus').textContent = error.message;
    } finally {
      searching = false;
      $('runQuery').disabled = $('searchSource').options.length < 2;
    }
  });
  $('enableAgents').onchange = safe(async () => {
    const el = $('enableAgents');
    el.disabled = true;
    try {
      await change({ action: 'settings', key: 'enabled', value: el.checked });
    } finally {
      el.checked = !!state.enabled;
      el.disabled = false;
    }
  });
  $('checkMcp').onclick = safe(async () => {
    testing = true;
    $('checkMcp').disabled = true;
    const output = $('testResult');
    output.dataset.tested = 'pending';
    output.textContent = 'در حال آزمایش اتصال و جست‌وجوی معنایی…';
    try {
      const result = await index({ action: 'test' });
      if (!state.enabled) return;
      output.dataset.tested = 'yes';
      output.textContent =
        'اتصال برقرار شد • جست‌وجوی معنایی فعال • ' +
        fa(result.tools) +
        ' ابزار • ' +
        (result.books
          ? fa(result.books) + ' کتاب در صفحهٔ اول'
          : 'هنوز کتابی مجاز نیست. از منابع کتاب انتخاب کنید.');
    } catch (error) {
      if (state.enabled)
        output.textContent = error.message.startsWith('سرور')
          ? error.message
          : 'اتصال برقرار نشد. لوما را دوباره اجرا و دسترسی را بررسی کنید.';
    } finally {
      testing = false;
      $('checkMcp').disabled = !state.enabled;
    }
  });
  function guide() {
    if (!config) return;
    const app = $('mcpClient').value;
    const json = JSON.stringify;
    const claude = app === 'Claude Code';
    let snippet = json({ mcpServers: { luma: config } }, null, 2);
    let hint = 'اگر تنظیمات دیگری دارید، فقط ورودی luma را به فهرست mcpServers اضافه کنید.';
    if (app === 'Codex') {
      snippet = [
        '[mcp_servers.luma]',
        'command = ' + json(config.command),
        'args = ' + json(config.args),
        '[mcp_servers.luma.env]',
        'ELECTRON_RUN_AS_NODE = "1"',
      ].join('\n');
      hint =
        'در تنظیمات Codex، فایل config.toml را باز کنید. این بخش را یک بار اضافه کنید و برنامه را دوباره باز کنید.';
    } else if (claude) {
      const windows = navigator.platform.startsWith('Win');
      const payload = json({ type: 'stdio', ...config }).replaceAll("'", windows ? "''" : "'\\''");
      snippet = windows
        ? "$OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n'" +
          payload +
          "' | claude mcp add-json --scope user luma -"
        : "claude mcp add-json --scope user luma '" + payload + "'";
      hint =
        'این دستور را در ' +
        (windows ? 'PowerShell با Claude Code نسخهٔ ۲٫۱٫۳۲۷ یا بالاتر' : 'ترمینال') +
        '، بیرون از جلسهٔ Claude Code اجرا کنید. سپس در یک جلسهٔ جدید ‎/mcp را بررسی کنید.';
    } else if (app === 'Antigravity')
      hint =
        'از بخش MCP Servers مسیر فایل تنظیمات را پیدا کنید. ' + hint + ' سپس سرور را مجدد راه‌اندازی کنید.';
    $('guide').textContent = hint;
    $('configText').textContent = snippet;
  }
  $('mcpClient').onchange = guide;
  for (const [button, target] of [
    ['copyConfig', 'configText'],
    ['copyExample', 'example'],
  ]) {
    $(button).onclick = safe(async () => {
      await navigator.clipboard.writeText($(target).textContent);
      notify('کپی شد.');
    });
  }
  const init = safe(async () => {
    config = await index({ action: 'config' });
    guide();
    await change({ action: 'status' });
    for (const i of state.items) {
      if (!book(i.id)) {
        await change({ action: 'remove', id: i.id, deleteBook: true });
        continue;
      }
      if (i.translations) prepareTranslations(book(i.id));
      await sync(i.id, 'summaries');
      await sync(i.id, 'highlights');
    }
    initialized = true;
    if (!$('settings').hidden) drawRows();
    pump();
  });
  return { init, open, hide, find, sync, remove, back: prefs.back, hasIndex: (id) => !!item(id)?.pieces };
}
