import { setupTranslation } from './translate.js';
import MarkdownIt from 'markdown-it';

// Model responses are untrusted. Keep typography, without HTML, navigation or media loads.
export const markdown = new MarkdownIt({ html: false, linkify: false, breaks: true });
markdown.renderer.rules.image = () => '';
markdown.renderer.rules.link_open = markdown.renderer.rules.link_close = () => '';

export function setupAI($, db, notify, current, showSummaries, onSummary, showTranslation) {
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
  const summaryLengths = {
    1: ['یک بند', '۱ بند کوتاه'],
    2: ['متعادل', '۲ تا ۳ بند کوتاه'],
    3: ['مفصل', '۴ تا ۶ بند'],
  };
  const lengthInput = $('summaryLength');
  function updateSummaryLength() {
    const [label, detail] = summaryLengths[lengthInput.value];
    lengthInput.setAttribute('aria-valuetext', label + '، ' + detail);
    lengthInput.style.setProperty('--summary-length-fill', (Number(lengthInput.value) - 1) * 50 + '%');
    $('summaryLengthValue').textContent = detail;
  }
  lengthInput.oninput = updateSummaryLength;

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
  async function listSummaries() {
    const pane = $('summariesPane');
    const { active, source } = current();
    const version = ++listVersion;
    pane.replaceChildren();
    try {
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
        button.onclick = () => openAssistant('summary', entry);
        pane.append(button);
      }
    } catch {
      notify('فهرست خلاصه‌ها خوانده نشد.');
    }
  }

  function options(show) {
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
    lengthInput.disabled = !!partial;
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
    const text = $('answer').value;
    $('answer').hidden = !summary || !editing;
    $('translatePane').hidden = summary;
    $('readingSummary').hidden = !summary || editing || !text;
    $('actions').hidden = editing;
    $('editActions').hidden = !editing;
    $('editSummary').hidden = !summary || running || !text;
    $('summaryOptions').hidden = !summary || !summaryReady || editing || running;
    $('openSummaries').hidden = !summary || editing || running;
    $('generate').classList.toggle('primary', !summary || running || !text || !!partial);
    $('copy').hidden = $('export').hidden = summary && (running || !text);
    if (summary) displayComposer();
    if (summary && !editing) {
      $('summaryContent').innerHTML = markdown.render(text);
      if (!running) $('readingSummary').scrollTop = 0;
    }
  }
  function readMode() {
    editing = false;
    $('answer').value = savedText;
    if (partial) summaryStatus('idle', 'خلاصهٔ ناتمام', 'برای تکمیل خلاصه، «ادامه» را بزنید.');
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
    if (!editing) reloadDraft();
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
    summaryReady = false;
    retrySummaryLoad = undefined;
    savedFocus = $('summaryFocus').value = '';
    savedLength = 2;
    lengthInput.value = savedLength;
    updateSummaryLength();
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
          $('readingSummary').style.setProperty('--size', $('page').style.getPropertyValue('--size'));
          await loadDraft(entry, true);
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
  $('summary').onclick = () => openAssistant('summary');
  $('ai').onclick = () => openAssistant('translate');
  function summaryLoadError(error, retry) {
    retrySummaryLoad = retry;
    summaryStatus('error', 'آماده‌سازی خلاصه انجام نشد', error.message);
    $('generate').textContent = 'تلاش دوباره';
    $('generate').disabled = false;
  }
  async function reloadDraft() {
    retrySummaryLoad = undefined;
    try {
      await loadDraft();
    } catch (error) {
      if (task === 'summary' && assistant.open) summaryLoadError(error, reloadDraft);
    }
  }
  async function loadDraft(entry, findSaved = false) {
    if (task === 'translate') return translator.load(services.find((s) => s.id === $('engine').value));
    const id = ++version;
    const { active } = current();
    let engine = $('engine').value;
    let model = services.find((s) => s.id === engine).model;
    const part = task === 'summary' ? summaryRange.start : Number($('part').value);
    const multi = task === 'summary' && summaryRange.end - part > 1;
    const range = multi ? part + '-' + summaryRange.end : part;
    if (findSaved && !entry) {
      const existing = await summaries(active.id, range);
      if (id !== version || !assistant.open) return;
      entry = existing[0];
    }
    if (entry) {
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
    const draft = entry?.record || (await db.get('drafts', key));
    if (id !== version || !assistant.open) return;
    $('answer').disabled = false;
    $('generate').disabled = false;
    partial = draft?.partial;
    summaryReady = true;
    savedFocus = draft?.focus || '';
    savedLength = Object.hasOwn(summaryLengths, draft?.length) ? Number(draft.length) : 2;
    if (draft) {
      $('summaryFocus').value = savedFocus;
      lengthInput.value = savedLength;
      updateSummaryLength();
    }
    savedText = $('answer').value = draft?.text || '';
    $('generate').textContent = !services.find((s) => s.id === engine).connected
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
    const length = Number(lengthInput.value);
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
  return { listSummaries, summaries, prepare, clearKey, resume };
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
