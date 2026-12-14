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
  }
  function display() {
    const summary = task === 'summary';
    const text = $('answer').value;
    $('answer').hidden = !summary || !editing;
    $('translatePane').hidden = summary;
    $('readingSummary').hidden = !summary || editing;
    $('actions').hidden = editing;
    $('editActions').hidden = !editing;
    $('editSummary').hidden = !summary || running || !text;
    $('summaryOptions').hidden = !summary || editing || running;
    $('openSummaries').hidden = !summary || editing || running;
    $('generate').classList.toggle('primary', !summary || running || !text || !!partial);
    $('copy').hidden = $('export').hidden = summary && !text;
    if (summary && !editing) {
      $('summaryContent').innerHTML = markdown.render(text);
      if (!running) $('readingSummary').scrollTop = 0;
    }
  }
  function readMode() {
    editing = false;
    $('answer').value = savedText;
    $('job').textContent = partial
      ? 'خلاصهٔ ناتمام · پیشرفت ذخیره شده است.'
      : savedText
        ? 'ذخیره‌شده در خلاصه‌های این کتاب'
        : '';
    options(!savedText);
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
    $('job').textContent = '';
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
    if (!editing) loadDraft();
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
    const { source, active } = current();
    const position = translator.busy ? translator.part : (entry?.start ?? active.position);
    const summary = mode === 'summary';
    task = mode;
    if (!translator.busy) translator.reset();
    assistant.classList.toggle('summary', summary);
    editing = false;
    savedText = '';
    partial = 0;
    options(!summary);
    $('answer').value = '';
    $('job').textContent = '';
    $('notice').textContent = '';
    $('part').hidden = summary;
    $('summaryTitle').hidden = !summary;
    $('summaryTitle').textContent = '';
    $('generate').disabled = true;
    assistant.querySelector('h2').textContent = summary ? 'خلاصهٔ فارسی' : 'ترجمه به فارسی';
    $('part').replaceChildren(...source.labels.map((label, i) => new Option(label, i)));
    $('part').value = position;
    display();
    assistant.showModal();
    assistant.querySelector('section').inert = true;
    try {
      await refresh(entry?.engine || localStorage.engine);
      const range =
        summary && source.chapter
          ? await source.chapter(position)
          : { start: position, end: position + 1, label: source.labels[position] };
      if (session !== opening || !assistant.open) return;
      summaryRange = entry
        ? { start: entry.start, end: entry.end, label: entry.record.title || range.label }
        : range;
      $('summaryTitle').textContent = summaryRange.label;
      $('readingSummary').style.setProperty('--size', $('page').style.getPropertyValue('--size'));
      if (summary) await loadDraft(entry, true);
      else
        await translator.load(
          services.find((s) => s.id === $('engine').value),
          true,
        );
    } finally {
      if (session === opening) assistant.querySelector('section').inert = false;
    }
    if (
      session === opening &&
      !entry &&
      summary &&
      assistant.open &&
      !$('answer').value &&
      services.find((s) => s.id === $('engine').value)?.connected
    )
      $('generate').click();
  }
  $('summary').onclick = () => openAssistant('summary');
  $('ai').onclick = () => openAssistant('translate');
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
    if (id !== version) return;
    $('answer').disabled = false;
    $('generate').disabled = false;
    partial = draft?.partial;
    savedText = $('answer').value = draft?.text || '';
    $('job').textContent = partial ? 'بخشی از کار ذخیره شده است.' : draft ? 'پیش‌نویس ذخیره‌شده' : '';
    $('generate').textContent = !services.find((s) => s.id === engine).connected
      ? 'اتصال به سرویس'
      : partial
        ? 'ادامه'
        : draft
          ? 'تولید دوباره'
          : 'شروع';
    if (task === 'summary') readMode();
    else display();
  }
  $('trEnd').onchange = $('trScope').onchange = $('part').onchange = () => loadDraft();
  $('engine').onchange = () => {
    localStorage.engine = $('engine').value;
    loadDraft();
  };
  async function save() {
    const record = { text: $('answer').value, partial };
    if (task === 'summary') {
      record.title = summaryRange.label;
      record.updated = Date.now();
    }
    await db.put('drafts', record, key);
    if (task === 'summary') onSummary(key.split(':')[0]);
    if (task === 'summary') savedText = record.text;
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
    interrupted = true;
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
    const engine = $('engine').value;
    const service = services.find((s) => s.id === engine);
    if (!service?.connected) return $('configure').click();
    if (task === 'translate') return translator.generate(service);
    if (task === 'summary' && storedModel !== service.model) {
      await loadDraft();
      return notify('مدل سرویس تغییر کرده است. برای استفاده از مدل فعلی، شروع را بزنید.');
    }
    if ($('answer').value && !partial && !confirm('متن فعلی با نتیجهٔ جدید جایگزین شود؟')) return;
    const summary = task === 'summary';
    const previous = savedText;
    const keepPrevious = summary && previous && !partial;
    const controls = ['engine', 'part', 'configure', 'answer'];
    running = true;
    interrupted = false;
    for (const id of controls) $(id).disabled = true;
    $('generate').textContent = 'توقف';
    if (summary) {
      options(false);
      if (keepPrevious) $('answer').value = '';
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
        $('job').textContent =
          'پردازش ' + (n + 1).toLocaleString('fa') + ' از ' + chunks.length.toLocaleString('fa');
        const result = await call(api.generate(engine, task, chunks[n]));
        if (interrupted) throw Error('متوقف شد.');
        $('answer').value = (n ? $('answer').value + '\n\n' : '') + result;
        partial = n + 1 < chunks.length || (task === 'summary' && chunks.length > 1) ? n + 1 : 0;
        if (summary) display();
        if (!keepPrevious || !partial) await save();
      }
      if (interrupted) throw Error('متوقف شد.');
      if (task === 'summary' && chunks.length > 1) {
        $('job').textContent = 'در حال جمع‌بندی فصل…';
        let draft = $('answer').value;
        for (let pass = 0; pass < 4; pass++) {
          const pieces = splitText(draft, 15000);
          const summaries = [];
          for (const piece of pieces) {
            if (interrupted) throw Error('متوقف شد.');
            summaries.push(await call(api.generate(engine, 'summary', piece)));
          }
          draft = summaries.join('\n\n');
          if (pieces.length === 1) break;
        }
        if (interrupted) throw Error('متوقف شد.');
        $('answer').value = draft;
        partial = 0;
        await save();
      }
      $('job').textContent = summary ? 'ذخیره‌شده در خلاصه‌های این کتاب' : 'پیش‌نویس ذخیره شد.';
    } catch (error) {
      if (keepPrevious) {
        $('answer').value = previous;
        partial = 0;
      }
      if (summary && !$('answer').value) options(true);
      $('job').textContent = error.message;
    } finally {
      running = false;
      if (summary) display();
      for (const id of controls) $(id).disabled = false;
      $('generate').textContent = partial ? 'ادامه' : $('answer').value ? 'تولید دوباره' : 'شروع';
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
