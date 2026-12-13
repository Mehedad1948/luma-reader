export function setupAI($, db, notify, current) {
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
    updateForm();
  }
  function updateForm() {
    const service = services.find((s) => s.id === $('provider').value);
    $('secret').value = '';
    $('model').value = service.model;
    $('forget').hidden = !service.connected;
    $('remember').checked = service.saved ?? true;
    $('connection').textContent = service.connected
      ? service.saved
        ? 'متصل · ذخیره روی دستگاه'
        : 'متصل · تا خروج از برنامه'
      : 'کلید را از سایت سرویس بگیرید.';
  }
  $('provider').onchange = updateForm;
  $('getKey').onclick = () => api.signup($('provider').value);
  settings.onclose = () => {
    $('secret').value = '';
    if (assistant.open) loadDraft();
  };
  $('manage').onclick = $('configure').onclick = async () => {
    await refresh(assistant.open ? $('engine').value : localStorage.engine);
    settings.showModal();
  };
  $('forget').onclick = async () => {
    try {
      const id = $('provider').value;
      await call(api.forget(id));
      await refresh(id);
      notify('کلید حذف شد.');
    } catch (error) {
      notify(error.message);
    }
  };
  $('account').onsubmit = async (e) => {
    e.preventDefault();
    const id = $('provider').value;
    $('connection').textContent = 'در حال آزمایش…';
    $('account').inert = true;
    try {
      await call(api.connect(id, $('secret').value.trim(), $('model').value.trim(), $('remember').checked));
      localStorage.engine = id;
      await refresh(id);
      settings.close();
      notify('اتصال به ' + id + ' برقرار شد.');
    } catch (error) {
      $('connection').textContent = error.message;
    } finally {
      $('account').inert = false;
    }
  };
  settings.oncancel = (e) => {
    if ($('account').inert) e.preventDefault();
  };
  settings.querySelector('.close').onclick = () => {
    if ($('account').inert) api.stop();
    else settings.close();
  };
  async function openAssistant(mode) {
    if (assistant.open) return;
    const session = ++opening;
    const { source, active } = current();
    const position = active.position;
    const summary = mode === 'summary';
    task = mode;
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
    assistant.showModal();
    assistant.querySelector('section').inert = true;
    try {
      await refresh(localStorage.engine);
      const range =
        summary && source.chapter
          ? await source.chapter(position)
          : { start: position, end: position + 1, label: source.labels[position] };
      if (session !== opening || !assistant.open) return;
      summaryRange = range;
      $('summaryTitle').textContent = summaryRange.label;
      await loadDraft();
    } finally {
      if (session === opening) assistant.querySelector('section').inert = false;
    }
    if (
      session === opening &&
      summary &&
      assistant.open &&
      !$('answer').value &&
      services.find((s) => s.id === $('engine').value)?.connected
    )
      $('generate').click();
  }
  $('summary').onclick = () => openAssistant('summary');
  $('ai').onclick = () => openAssistant('translate');
  async function loadDraft() {
    const id = ++version;
    const { active } = current();
    const engine = $('engine').value;
    const model = services.find((s) => s.id === engine).model;
    const part = task === 'summary' ? summaryRange.start : Number($('part').value);
    const multi = task === 'summary' && summaryRange.end - part > 1;
    key = [active.id, multi ? part + '-' + summaryRange.end : part, task, engine, model].join(':');
    $('notice').textContent =
      'متن ' +
      (multi ? 'فصل' : active.format === 'PDF' ? 'صفحه' : 'بخش') +
      ' انتخابی برای پردازش به ' +
      engine +
      ' فرستاده می‌شود. نتیجه روی این دستگاه ذخیره می‌شود.';
    $('answer').value = '';
    $('answer').disabled = true;
    $('generate').disabled = true;
    const draft = await db.get('drafts', key);
    if (id !== version) return;
    $('answer').disabled = false;
    $('generate').disabled = false;
    partial = draft?.partial;
    $('answer').value = draft?.text || '';
    $('job').textContent = partial ? 'بخشی از کار ذخیره شده است.' : draft ? 'پیش‌نویس ذخیره‌شده' : '';
    $('generate').textContent = !services.find((s) => s.id === engine).connected
      ? 'اتصال به سرویس'
      : partial
        ? 'ادامه'
        : draft
          ? 'تولید دوباره'
          : 'شروع';
  }
  $('part').onchange = loadDraft;
  $('engine').onchange = () => {
    localStorage.engine = $('engine').value;
    loadDraft();
  };
  function save() {
    return db.put('drafts', { text: $('answer').value, partial }, key);
  }
  $('answer').oninput = () => save().catch(() => notify('ذخیرهٔ متن ممکن نشد.'));
  $('copy').onclick = async () => {
    if (!$('answer').value) return notify('هنوز متنی تولید نشده است.');
    try {
      await navigator.clipboard.writeText($('answer').value);
      notify('کپی شد.');
    } catch {
      $('answer').select();
      notify('برای کپی از میان‌بر صفحه‌کلید استفاده کنید.');
    }
  };
  $('export').onclick = () => {
    if (!$('answer').value) return notify('هنوز متنی تولید نشده است.');
    const a = document.createElement('a');
    a.download = current().active.title + '-' + task + '-' + (Number($('part').value) + 1) + '.txt';
    a.href = URL.createObjectURL(
      new Blob(['\ufeff', $('answer').value], { type: 'text/plain;charset=utf-8' }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  function stop() {
    interrupted = true;
    api.stop();
  }
  assistant.oncancel = (e) => {
    if (running) {
      e.preventDefault();
      stop();
    }
  };
  assistant.querySelector('.close').onclick = () => (running ? stop() : assistant.close());
  $('generate').onclick = async () => {
    if (running) return stop();
    const engine = $('engine').value;
    if (!services.find((s) => s.id === engine).connected) return $('configure').click();
    if ($('answer').value && !partial && !confirm('متن فعلی با نتیجهٔ جدید جایگزین شود؟')) return;
    const controls = ['engine', 'part', 'configure', 'answer'];
    running = true;
    interrupted = false;
    for (const id of controls) $(id).disabled = true;
    $('generate').textContent = 'توقف';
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
        await save();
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
      $('job').textContent = 'پیش‌نویس ذخیره شد.';
    } catch (error) {
      $('job').textContent = error.message;
    } finally {
      running = false;
      for (const id of controls) $(id).disabled = false;
      $('generate').textContent = partial ? 'ادامه' : $('answer').value ? 'تولید دوباره' : 'شروع';
    }
  };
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
