import { setupTranslation } from './translate.js';
import MarkdownIt from 'markdown-it';

// Model responses are untrusted. Keep typography, without HTML, navigation or media loads.
export const markdown = new MarkdownIt({ html: false, linkify: false, breaks: true });
markdown.renderer.rules.image = () => '';
markdown.renderer.rules.link_open = markdown.renderer.rules.link_close = () => '';

export function setupAI($, db, notify, current, showSummaries, onSummary, showTranslation, showSummary) {
  const translator = setupTranslation({ $, db, current, notify, call, show: showTranslation });
  const api = window.luma;
  const settings = $('settings');
  const assistant = $('assistant');
  let services = [],
    running = false,
    interrupted = false,
    key = '',
    version = 0;
  let partial = null;
  let task = 'translate';
  let summaryRange;
  let summaryMode = 'ai';
  let summaryPoll;
  let pendingMcpRefresh = false;
  let preparingMcp = false;
  let opening = 0;
  let editing = false;
  let writing = false;
  let savedText = '';
  let storedModel = '';
  let listVersion = 0;
  let retrySummaryLoad;
  let summaryReady = false;
  let savedFocus = '';
  let savedLength = 2;
  const lengthGroup = $('summaryLength');
  const lengthOptions = new Map(
    Array.from(lengthGroup.querySelectorAll('input'), (input) => [Number(input.value), input]),
  );

  const rangeKey = (start, end) => end > start + 1 ? start + '-' + end : start;
  async function importMcpSummaries(bookId, range) {
    const results = await call(api.index({ action: 'summaryResults', id: bookId, start: range?.start, end: range?.end }));
    if (!results.length) return false;
    const tx = db.transaction(['books', 'drafts'], 'readwrite');
    let imported = false;
    if (await tx.objectStore('books').getKey(bookId)) {
      const drafts = tx.objectStore('drafts');
      for (const result of results) {
        const id = [bookId, rangeKey(result.start, result.end), 'summary', 'MCP', result.id].join(':');
        if (await drafts.getKey(id)) continue;
        await drafts.add({ text: result.text, title: result.title, updated: result.updated }, id);
        imported = true;
      }
    }
    await tx.done;
    if (imported) onSummary(bookId);
    return imported;
  }
  async function summaries(bookId, part) {
    const prefix = bookId + ':' + (part === undefined ? '' : part + ':summary:');
    const keys = await db.getAllKeys('drafts', IDBKeyRange.bound(prefix, prefix + '\uffff'));
    const entries = [];
    for (const id of keys) {
      const [, range, kind, engine, ...model] = id.split(':');
      if (kind !== 'summary') continue;
      const [start, end = start + 1] = range.split('-').map(Number);
      const record = await db.get('drafts', id);
      if (!record?.text?.trim()) continue;
      entries.push({ id, start, end, engine, model: model.join(':'), record });
    }
    return entries.sort(
      (a, b) =>
        a.start - b.start ||
        Number(!!a.record.partial) - Number(!!b.record.partial) ||
        (b.record.updated || 0) - (a.record.updated || 0),
    );
  }
  async function summaryBookIds() {
    const [keys, mcpBooks] = await Promise.all([
      db.getAllKeys('drafts'),
      call(api.index({ action: 'summaryBookIds' })).catch(() => []),
    ]);
    const ids = new Set(mcpBooks);
    for (const key of keys) {
      const [id, , kind] = key.split(':');
      if (kind === 'summary') ids.add(id);
    }
    return ids;
  }
  async function listSummaries() {
    const pane = $('summariesPane');
    const { active, source } = current();
    const version = ++listVersion;
    pane.replaceChildren();
    try {
      await importMcpSummaries(active.id).catch(() => {});
      const entries = await summaries(active.id);
      if (current().active !== active || version !== listVersion) return;
      if (!entries.length) {
        const hint = document.createElement('p');
        hint.className = 'hint';
        hint.textContent =
          'برای ذخیرهٔ اولین خلاصه، فصل دلخواه را باز کنید و دکمهٔ خلاصه در بالای صفحه را بزنید.';
        pane.append(hint);
      }
      for (const entry of entries) {
        const button = document.createElement('button');
        const title = document.createElement('strong');
        title.dir = 'auto';
        title.textContent = entry.record.title || source.labels[entry.start];
        const description = document.createElement('small');
        description.textContent = [
          entry.record.partial ? 'ناتمام' : '',
          entry.engine,
          entry.record.updated ? new Date(entry.record.updated).toLocaleDateString('fa-IR') : '',
        ]
          .filter(Boolean)
          .join(' · ');
        button.title = entry.model;
        button.append(title, description);
        button.onclick = () => showSummary(entry);
        pane.append(button);
      }
    } catch {
      notify('فهرست خلاصه‌ها خوانده نشد.');
    }
  }

  function options(show) {
    if (task === 'summary' && summaryMode === 'mcp') show = false;
    $('providerRow').hidden = !show;
    $('notice').hidden = !show;
    $('summaryOptions').setAttribute('aria-expanded', String(show));
    displayComposer();
  }
  function displayComposer() {
    $('summaryComposer').hidden =
      task !== 'summary' || !summaryReady || editing || running ||
      (!!$('answer').value && $('providerRow').hidden);
    $('summaryFocus').readOnly = !!partial;
    lengthGroup.disabled = !!partial;
    $('summaryLengthHint').hidden = !partial;
    $('summaryFocusHint').textContent = partial
      ? 'برای ادامه، همان تمرکزِ پیش‌نویس استفاده می‌شود.'
      : 'این نکات همراه متن فصل به سرویس انتخاب‌شده فرستاده می‌شوند.';
  }
  function summaryStatus(state, title = '', detail = '', progress) {
    const panel = $('summaryState');
    panel.hidden = !state;
    panel.dataset.state = state;
    $('summaryStateTitle').textContent = title;
    $('summaryStateDetail').textContent = detail;
    $('summaryAnnouncement').textContent = [title, detail].filter(Boolean).join(' — ');
    const bar = $('summaryProgress');
    bar.hidden = !progress;
    if (progress) {
      bar.max = progress.total;
      bar.value = progress.done;
    }
  }
  function display() {
    const summary = task === 'summary';
    const mcp = summary && summaryMode === 'mcp';
    const text = $('answer').value;
    $('answer').hidden = !summary || !editing;
    $('translatePane').hidden = summary;
    $('translationModes').hidden = summary;
    $('readingSummary').hidden = !summary || editing || !text;
    $('actions').hidden = editing || (mcp && !text);
    $('editActions').hidden = !editing;
    $('editSummary').hidden = !summary || running || !text;
    $('summaryOptions').hidden = !summary || mcp || !summaryReady || editing || running;
    $('summaryFullscreen').hidden = !summary || editing || running || !summaryReady || !text;
    $('summaryModes').hidden = !summary;
    $('summaryAI').disabled = $('summaryMCP').disabled = !summaryReady || editing || running || preparingMcp;
    $('summaryAI').setAttribute('aria-pressed', String(!mcp));
    $('summaryMCP').setAttribute('aria-pressed', String(mcp));
    $('mcpSummary').hidden = !mcp || editing;
    $('generate').hidden = mcp;
    $('openSummaries').hidden = !summary || editing || running;
    $('generate').classList.toggle('primary', !summary || running || !text || !!partial);
    $('copy').hidden = $('export').hidden = running || !text;
    if (summary) {
      displayComposer();
      if (mcp) $('summaryComposer').hidden = $('summaryState').hidden = true;
    }
    if (summary && !editing) {
      $('summaryContent').innerHTML = markdown.render(text);
      if (!running) $('readingSummary').scrollTop = 0;
    }
  }
  function readMode() {
    editing = false;
    $('answer').value = savedText;
    if (summaryMode === 'mcp') summaryStatus('');
    else if (partial) summaryStatus('idle', 'خلاصهٔ ناتمام', 'برای تکمیل خلاصه، «ادامه» را بزنید.');
    else if (savedText) summaryStatus('saved', 'ذخیره‌شده در خلاصه‌های کتاب');
    else if (!services.find((s) => s.id === $('engine').value)?.connected) {
      summaryStatus('idle', 'اتصال به سرویس لازم است', 'برای خلاصه‌سازی، یک سرویس متصل را انتخاب کنید.');
    } else summaryStatus('idle', 'آمادهٔ خلاصه‌سازی');
    options(!services.find((s) => s.id === $('engine').value)?.connected);
    display();
  }
  $('openSummaries').onclick = () => {
    assistant.close();
    showSummaries();
  };
  $('summaryOptions').onclick = () => options($('providerRow').hidden);
  $('summaryFullscreen').onclick = () => {
    if (editing || running || !summaryReady || !savedText.trim()) return;
    const [, , , engine, ...model] = key.split(':');
    const entry = {
      id: key, start: summaryRange.start, end: summaryRange.end, engine, model: model.join(':'),
      record: { text: savedText, title: summaryRange.label, partial, focus: savedFocus, length: savedLength },
    };
    assistant.close();
    showSummary(entry);
  };

  function mcpContext() {
    const { active, source } = current();
    const range = summaryRange;
    const session = opening;
    return {
      active, source, range,
      valid: () => assistant.open && opening === session && current().active === active &&
        task === 'summary' && summaryMode === 'mcp' && summaryRange === range,
    };
  }
  function resetMcpStatus() {
    $('mcpSummaryAccess').textContent = 'در حال بررسی دسترسی کتاب…';
    $('mcpSummaryStatus').textContent = '';
    $('copyMcpSummary').disabled = true;
  }
  async function watchMcp() {
    clearTimeout(summaryPoll);
    const { active, range, valid } = mcpContext();
    const access = $('mcpSummaryAccess');
    const status = $('mcpSummaryStatus');
    const button = $('copyMcpSummary');
    if (!valid() || preparingMcp) return;
    try {
      const state = await call(api.index({ action: 'summaryStatus', id: active.id, start: range.start, end: range.end }));
      if (!valid()) return;
      const imported = await importMcpSummaries(active.id, range);
      if (!valid()) return;
      if (imported) pendingMcpRefresh = true;
      if (pendingMcpRefresh && !editing && !writing && !preparingMcp) {
        await loadDraft(undefined, true);
        pendingMcpRefresh = false;
      }
      if (!valid()) return;
      button.disabled = !state.enabled || !state.shared || preparingMcp;
      const accessText = state.shared ? 'دسترسی این کتاب به MCP مجاز است.' : 'دسترسی این کتاب به MCP فعال نیست.';
      if (access.textContent !== accessText) access.textContent = accessText;
      const statusText = !state.enabled ? 'اتصال MCP در تنظیمات خاموش است.' :
        !state.shared ? '' :
        state.pending ? 'در انتظار خلاصه از ایجنت…' :
        savedText ? 'خلاصه در کتاب ذخیره شده است.' : 'پرامپت را به ایجنت متصل به لوما بدهید.';
      if (status.textContent !== statusText) status.textContent = statusText;
    } catch {
      if (valid()) {
        button.disabled = true;
        access.textContent = 'وضعیت دسترسی کتاب خوانده نشد.';
        status.textContent = '';
      }
    } finally {
      if (valid() && !preparingMcp) summaryPoll = setTimeout(watchMcp, 2500);
    }
  }
  async function switchSummary(mode) {
    if (mode === summaryMode) return;
    clearTimeout(summaryPoll);
    summaryMode = mode;
    $('answer').value = savedText = '';
    resetMcpStatus();
    options(false);
    display();
    await reloadDraft(true);
    if (mode === 'mcp' && mcpContext().valid()) watchMcp();
  }
  $('summaryAI').onclick = () => switchSummary('ai');
  $('summaryMCP').onclick = () => switchSummary('mcp');
  $('copyMcpSummary').onclick = async () => {
    if (preparingMcp) return;
    const { active, source, range, valid } = mcpContext();
    clearTimeout(summaryPoll);
    preparingMcp = true;
    $('copyMcpSummary').disabled = true;
    $('mcpSummaryStatus').textContent = 'در حال آماده‌سازی فصل…';
    display();
    try {
      const scope = { id: active.id, start: range.start, end: range.end };
      const state = await call(api.index({ action: 'summaryStatus', ...scope }));
      if (!valid()) return;
      if (!state.enabled) throw Error('دسترسی MCP را در مدیریت منابع روشن کنید.');
      if (!state.shared) throw Error('دسترسی این کتاب به MCP در مدیریت منابع فعال نیست.');
      let request = state.pending;
      if (!request) {
        const pages = [];
        for (let part = range.start; part < range.end; part++) {
          pages.push(await source.text(part));
          if (!valid()) return;
        }
        const text = pages.join('\n');
        if (!text.trim()) throw Error('این فصل متن قابل استخراج ندارد.');
        request = await call(api.index({ action: 'startSummary', ...scope, title: range.label, source: splitText(text, 11000) }));
      }
      if (!valid()) return;
      await call(api.copyText(
        'این فصل را به فارسی خلاصه کن و خلاصه را در لوما ذخیره کن.\n' +
        'کتاب: ' + JSON.stringify(active.title) + '\n' +
        'فصل: ' + JSON.stringify(range.label) + '\n' +
        'شناسهٔ درخواست: ' + request.id,
      ));
      notify('پرامپت کپی شد.');
    } catch (error) {
      if (valid()) notify(error.message);
    } finally {
      preparingMcp = false;
      if (assistant.open && task === 'summary') {
        display();
        if (summaryMode === 'mcp') watchMcp();
      }
    }
  };
  $('editSummary').onclick = () => {
    editing = true;
    options(false);
    summaryStatus('');
    display();
    $('answer').focus();
  };
  $('cancelEdit').onclick = readMode;
  $('saveSummary').onclick = async () => {
    if (!$('answer').value.trim()) return notify('متن خلاصه را وارد کنید.');
    writing = true;
    $('editActions').inert = true;
    $('answer').readOnly = true;
    try {
      await save();
      readMode();
      notify('تغییرات ذخیره شد.');
    } catch {
      notify('ذخیره انجام نشد. دوباره تلاش کنید.');
    } finally {
      writing = false;
      $('editActions').inert = false;
      $('answer').readOnly = false;
    }
  };
  assistant.addEventListener('close', () => {
    clearTimeout(summaryPoll);
    if (!$('summariesPane').hidden && current().active) listSummaries();
  });
  async function call(promise) {
    const response = await promise;
    if (response?.error || !response) throw Error(response?.error || 'اتصال برقرار نشد.');
    return response.value;
  }
  async function refresh(id) {
    services = await call(api.services());
    for (const select of document.querySelectorAll('.providers')) {
      select.replaceChildren(...services.map((s) => new Option(s.id + (s.connected ? ' ✓' : ''), s.id)));
      select.value = services.some((s) => s.id === id) ? id : services[0].id;
    }
    drawChoices();
    updateForm();
  }
  function clearKey() {
    $('secret').value = '';
    $('secret').type = 'password';
    $('revealKey').setAttribute('aria-pressed', 'false');
    $('revealKey').title = 'نمایش کلید';
    $('revealKey').setAttribute('aria-label', 'نمایش کلید');
  }
  function updateForm() {
    const service = services.find((s) => s.id === $('provider').value);
    if (!service) return;
    clearKey();
    $('model').value = service.model;
    $('model').hidden = true;
    $('showModel').setAttribute('aria-expanded', 'false');
    $('keyLabel').textContent = service.connected ? 'جایگزینی کلید ' + service.id : 'کلید ' + service.id;
    $('forget').hidden = !service.connected;
    $('remember').checked = service.saved ?? true;
    $('connection').textContent = service.connected
      ? service.saved
        ? 'متصل · ذخیره روی دستگاه'
        : 'متصل · تا خروج از برنامه'
      : '';
    $('connection').classList.remove('danger');
    $('connect').textContent = service.connected ? 'آزمایش و جایگزینی' : 'آزمایش و اتصال';
    for (const button of $('serviceChoices').children) {
      button.setAttribute('aria-pressed', String(button.dataset.id === service.id));
    }
  }
  function drawChoices() {
    $('serviceChoices').replaceChildren(
      ...services.map((service) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.id = service.id;
        const title = document.createElement('bdi');
        title.textContent = service.id;
        const state = document.createElement('span');
        state.textContent = service.connected ? 'متصل' : 'بدون کلید';
        if (service.connected) button.classList.add('connected');
        button.append(title, state);
        button.onclick = () => {
          if ($('provider').value === service.id) return;
          $('provider').value = service.id;
          updateForm();
        };
        return button;
      }),
    );
  }
  $('provider').onchange = updateForm;
  $('revealKey').onclick = () => {
    const reveal = $('secret').type === 'password';
    $('secret').type = reveal ? 'text' : 'password';
    $('revealKey').setAttribute('aria-pressed', String(reveal));
    $('revealKey').title = reveal ? 'پنهان کردن کلید' : 'نمایش کلید';
    $('revealKey').setAttribute('aria-label', $('revealKey').title);
  };
  $('showModel').onclick = () => {
    $('model').hidden = !$('model').hidden;
    $('showModel').setAttribute('aria-expanded', String(!$('model').hidden));
    if (!$('model').hidden) $('model').focus();
  };
  $('getKey').onclick = () => api.signup($('provider').value);
  async function prepare(inReader) {
    await refresh(inReader ? $('engine').value : localStorage.engine);
  }
  function resume() {
    assistant.showModal();
    if (!editing) reloadDraft(summaryMode === 'mcp');
    if (task === 'summary' && summaryMode === 'mcp') watchMcp();
  }
  function changed(connected) {
    settings.dispatchEvent(new CustomEvent('servicesChanged', { detail: { connected } }));
  }
  $('forget').onclick = async () => {
    try {
      const id = $('provider').value;
      await call(api.forget(id));
      await refresh(id);
      changed(false);
      notify('کلید حذف شد.');
    } catch (error) {
      notify(error.message);
    }
  };
  $('account').onsubmit = async (e) => {
    e.preventDefault();
    const id = $('provider').value;
    $('connection').classList.remove('danger');
    $('connection').textContent = 'در حال آزمایش…';
    $('account').inert = true;
    try {
      await call(api.connect(id, $('secret').value.trim(), $('model').value.trim(), $('remember').checked));
      localStorage.engine = id;
      await refresh(id);
      $('account').inert = false;
      changed(true);
      notify('اتصال به ' + id + ' برقرار شد.');
    } catch (error) {
      $('connection').textContent = error.message;
      $('connection').classList.add('danger');
    } finally {
      $('account').inert = false;
    }
  };
  async function openAssistant(mode, entry) {
    if (assistant.open) return;
    if (translator.busy && (mode !== 'translate' || current().active !== translator.book)) {
      notify('ترجمه در حال انجام است. پس از پایان آن دوباره تلاش کنید.');
      return;
    }
    const session = ++opening;
    ++version;
    const { source, active } = current();
    const position = translator.busy ? translator.part : (entry?.start ?? active.position);
    const summary = mode === 'summary';
    task = mode;
    pendingMcpRefresh = false;
    summaryMode = entry?.engine === 'MCP' ? 'mcp' : 'ai';
    resetMcpStatus();
    summaryReady = false;
    retrySummaryLoad = undefined;
    savedFocus = $('summaryFocus').value = '';
    savedLength = 2;
    lengthOptions.get(savedLength).checked = true;
    if (!translator.busy) translator.reset();
    assistant.classList.toggle('summary', summary);
    editing = false;
    savedText = '';
    partial = 0;
    options(!summary);
    $('answer').value = '';
    $('job').textContent = '';
    summaryStatus('');
    $('notice').textContent = '';
    $('part').hidden = summary;
    $('summaryTitle').hidden = !summary;
    $('summaryTitle').textContent = source.labels[position] || '';
    $('generate').disabled = true;
    $('generate').textContent = summary ? 'خلاصه‌سازی' : 'شروع';
    assistant.querySelector('h2').textContent = summary ? 'خلاصهٔ فصل' : 'ترجمه به فارسی';
    $('part').replaceChildren(...source.labels.map((label, i) => new Option(label, i)));
    $('part').value = position;
    display();
    assistant.showModal();
    if (summary) {
      async function prepareSummary() {
        retrySummaryLoad = undefined;
        $('generate').disabled = true;
        summaryStatus('busy', 'در حال آماده‌سازی', 'در حال بررسی فصل و خلاصه‌های ذخیره‌شده…');
        try {
          await refresh(entry?.engine || localStorage.engine);
          const range = source.chapter
            ? await source.chapter(position)
            : { start: position, end: position + 1, label: source.labels[position] };
          if (session !== opening || !assistant.open) return;
          summaryRange = entry
            ? { start: entry.start, end: entry.end, label: entry.record.title || range.label }
            : range;
          $('summaryTitle').textContent = summaryRange.label;
          assistant.style.setProperty('--size', $('page').style.getPropertyValue('--size'));
          await importMcpSummaries(active.id, summaryRange).catch(() => {});
          if (session !== opening || !assistant.open) return;
          await loadDraft(entry, true, true);
          if (session === opening && assistant.open && summaryMode === 'mcp') watchMcp();
        } catch (error) {
          if (session === opening && assistant.open) summaryLoadError(error, prepareSummary);
        }
      }
      await prepareSummary();
      return;
    }
    assistant.querySelector('section').inert = true;
    try {
      await refresh(localStorage.engine);
      if (session !== opening || !assistant.open) return;
      await translator.load(services.find((s) => s.id === $('engine').value), true);
    } finally {
      if (session === opening) assistant.querySelector('section').inert = false;
    }
  }
  $('summary').onclick = () => openAssistant('summary', current().summary);
  $('ai').onclick = () => openAssistant('translate');
  function summaryLoadError(error, retry) {
    retrySummaryLoad = retry;
    summaryStatus('error', 'آماده‌سازی خلاصه انجام نشد', error.message);
    $('generate').textContent = 'تلاش دوباره';
    $('generate').disabled = false;
  }
  async function reloadDraft(findSaved = false) {
    retrySummaryLoad = undefined;
    try {
      await loadDraft(undefined, findSaved === true);
    } catch (error) {
      if (task === 'summary' && assistant.open) summaryLoadError(error, reloadDraft);
    }
  }
  async function loadDraft(entry, findSaved = false, initial = false) {
    if (task === 'translate') return translator.load(services.find((s) => s.id === $('engine').value));
    const id = ++version;
    const { active } = current();
    let engine = $('engine').value;
    let model = services.find((s) => s.id === engine).model;
    const part = task === 'summary' ? summaryRange.start : Number($('part').value);
    const multi = task === 'summary' && summaryRange.end - part > 1;
    const range = rangeKey(part, summaryRange.end);
    if (findSaved && !entry) {
      const existing = await summaries(active.id, range);
      if (id !== version || !assistant.open) return;
      entry = initial ? existing[0] : existing.find((item) => (item.engine === 'MCP') === (summaryMode === 'mcp'));
    }
    if (initial && entry?.engine === 'MCP') summaryMode = 'mcp';
    if (entry && entry.engine !== 'MCP') {
      engine = entry.engine;
      model = entry.model;
      $('engine').value = engine;
    }
    storedModel = model;
    key = entry?.id || [active.id, range, task, engine, model].join(':');
    $('notice').textContent =
      'متن ' +
      (multi ? 'فصل' : active.format === 'PDF' ? 'صفحه' : 'بخش') +
      ' انتخابی برای پردازش به ' +
      engine +
      ' فرستاده می‌شود. نتیجه روی این دستگاه ذخیره می‌شود.';
    $('answer').value = '';
    $('answer').disabled = true;
    $('generate').disabled = true;
    const draft = (entry || summaryMode === 'ai') ? await db.get('drafts', key) : undefined;
    if (id !== version || !assistant.open) return;
    $('answer').disabled = false;
    $('generate').disabled = false;
    partial = draft?.partial;
    summaryReady = true;
    savedFocus = draft?.focus || '';
    savedLength = lengthOptions.has(draft?.length) ? draft.length : 2;
    if (draft) {
      $('summaryFocus').value = savedFocus;
      lengthOptions.get(savedLength).checked = true;
    }
    savedText = $('answer').value = draft?.text || '';
    $('generate').textContent = !services.find((s) => s.id === engine)?.connected
      ? 'اتصال به سرویس'
      : partial
        ? 'ادامه'
        : draft
          ? 'تولید دوباره'
          : 'خلاصه‌سازی';
    readMode();
  }
  $('trEnd').onchange = $('trScope').onchange = $('part').onchange = reloadDraft;
  $('engine').onchange = () => {
    localStorage.engine = $('engine').value;
    reloadDraft();
  };
  async function save(focus = savedFocus, length = savedLength) {
    const record = { text: $('answer').value, partial };
    if (task === 'summary') {
      record.title = summaryRange.label;
      record.updated = Date.now();
      if (focus) record.focus = focus;
      record.length = length;
    }
    await db.put('drafts', record, key);
    if (task === 'summary') onSummary(key.split(':')[0]);
    if (task === 'summary') {
      savedText = record.text;
      savedFocus = focus;
      savedLength = length;
    }
  }

  function readableText() {
    return task === 'summary' ? $('summaryContent').innerText : $('answer').value;
  }
  $('copy').onclick = async () => {
    if (!$('answer').value) return notify('هنوز متنی تولید نشده است.');
    try {
      await navigator.clipboard.writeText(readableText());
      notify('کپی شد.');
    } catch {
      if (task === 'summary') window.getSelection().selectAllChildren($('summaryContent'));
      else $('answer').select();
      notify('برای کپی از میان‌بر صفحه‌کلید استفاده کنید.');
    }
  };
  $('export').onclick = () => {
    if (!$('answer').value) return notify('هنوز متنی تولید نشده است.');
    const a = document.createElement('a');
    a.download = current().active.title + '-' + task + '-' + (Number($('part').value) + 1) + '.txt';
    a.href = URL.createObjectURL(
      new Blob(['\ufeff', readableText()], { type: 'text/plain;charset=utf-8' }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  function stop() {
    if (interrupted) return;
    interrupted = true;
    if (task === 'summary') {
      summaryStatus('busy', 'در حال توقف…');
      $('generate').disabled = true;
    }
    api.stop();
  }
  function closeAssistant() {
    if (writing) return;
    if (translator.busy) return assistant.close();
    if (running) return stop();
    if (editing) {
      if ($('answer').value === savedText || confirm('از تغییرات ذخیره‌نشده صرف‌نظر شود؟')) readMode();
      return;
    }
    assistant.close();
  }
  assistant.oncancel = (e) => {
    e.preventDefault();
    closeAssistant();
  };
  assistant.querySelector('.close').onclick = closeAssistant;
  $('generate').onclick = async () => {
    if ($('generate').hidden) return;
    if (task === 'summary' && summaryMode === 'mcp') return;
    if (running) return stop();
    if (translator.busy) return translator.cancel();
    if (task === 'summary' && retrySummaryLoad) return retrySummaryLoad();
    const engine = $('engine').value;
    const service = services.find((s) => s.id === engine);
    if (!service?.connected) return $('configure').click();
    if (task === 'translate') return translator.generate(service);
    if (task === 'summary' && storedModel !== service.model) {
      await reloadDraft();
      return notify('مدل سرویس تغییر کرده است. برای استفاده از مدل فعلی، شروع را بزنید.');
    }
    if ($('answer').value && !partial && !confirm('متن فعلی با نتیجهٔ جدید جایگزین شود؟')) return;
    const summary = task === 'summary';
    const previous = savedText;
    const keepPrevious = summary && previous && !partial;
    const focus = $('summaryFocus').value.trim();
    const length = Number(lengthGroup.querySelector('input:checked').value);
    const controls = ['engine', 'part', 'configure', 'answer'];
    running = true;
    interrupted = false;
    for (const id of controls) $(id).disabled = true;
    $('generate').textContent = 'توقف';
    if (summary) {
      options(false);
      if (keepPrevious) $('answer').value = '';
      summaryStatus('busy', 'در حال خواندن فصل', 'متن فصل برای خلاصه‌سازی آماده می‌شود…');
      display();
    }
    try {
      const pages = [];
      const start = task === 'summary' ? summaryRange.start : Number($('part').value);
      const end = task === 'summary' ? summaryRange.end : start + 1;
      for (let i = start; i < end; i++) {
        if (interrupted) throw Error('متوقف شد.');
        pages.push(await current().source.text(i));
      }
      const text = pages.join('\n');
      if (!text.trim()) throw Error('این بخش متن قابل استخراج ندارد.');
      const chunks = splitText(text, task === 'summary' ? 11000 : 3400);
      let n = partial || 0;
      for (; n < chunks.length; n++) {
        if (interrupted) throw Error('متوقف شد.');
        summaryStatus('busy', 'در حال خلاصه‌سازی',
          'پردازش قسمت ' + (n + 1).toLocaleString('fa') + ' از ' + chunks.length.toLocaleString('fa'),
          { done: n, total: chunks.length });
        const result = await call(api.generate(engine, task, chunks[n], focus, length));
        if (interrupted) throw Error('متوقف شد.');
        $('answer').value = (n ? $('answer').value + '\n\n' : '') + result;
        partial = n + 1 < chunks.length || (task === 'summary' && chunks.length > 1) ? n + 1 : 0;
        if (summary) display();
        if (!keepPrevious || !partial) await save(focus, length);
      }
      if (interrupted) throw Error('متوقف شد.');
      if (task === 'summary' && chunks.length > 1) {
        summaryStatus('busy', 'در حال جمع‌بندی فصل', 'خلاصه‌های بخش‌ها در یک متن یکپارچه می‌شوند…');
        let draft = $('answer').value;
        for (let pass = 0; pass < 4; pass++) {
          const pieces = splitText(draft, 15000);
          const summaries = [];
          for (const piece of pieces) {
            if (interrupted) throw Error('متوقف شد.');
            summaries.push(await call(api.generate(engine, 'summary', piece, focus, length)));
          }
          draft = summaries.join('\n\n');
          if (pieces.length === 1) break;
        }
        if (interrupted) throw Error('متوقف شد.');
        $('answer').value = draft;
        partial = 0;
        await save(focus, length);
      }
      summaryStatus('saved', 'خلاصه آماده و ذخیره شد');
    } catch (error) {
      if (keepPrevious) {
        $('answer').value = previous;
        partial = 0;
      }
      if (interrupted) summaryStatus('idle', 'خلاصه‌سازی متوقف شد', partial ? 'می‌توانید از همین‌جا ادامه دهید.' : '');
      else summaryStatus('error', 'خلاصه‌سازی به پایان نرسید', error.message);
    } finally {
      running = false;
      if (summary) display();
      for (const id of controls) $(id).disabled = false;
      $('generate').disabled = false;
      $('generate').textContent = partial ? 'ادامه' : $('answer').value ? 'تولید دوباره' : 'خلاصه‌سازی';
    }
  };
  return { listSummaries, summaries, summaryBookIds, prepare, clearKey, resume };
}

function splitText(text, limit) {
  const parts = [];
  while (text.length > limit) {
    let end = text.lastIndexOf('\n', limit);
    if (end < limit / 2) end = text.lastIndexOf(' ', limit);
    if (end < limit / 2) end = limit;
    parts.push(text.slice(0, end));
    text = text.slice(end).trimStart();
  }
  if (text) parts.push(text);
  return parts;
}
