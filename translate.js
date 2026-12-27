import { readPage, translation } from './translation-source.js';

function decode(answer, batch) {
  let rows;
  try {
    rows = JSON.parse(
      answer
        .trim()
        .replace(/^\x60\x60\x60(?:json)?\s*/i, '')
        .replace(/\s*\x60\x60\x60$/, ''),
    ).translations;
  } catch {}
  const invalid = () => {
    throw Error('پاسخ مدل با بندهای کتاب تطابق نداشت. این دسته ذخیره نشد. دوباره تلاش کنید.');
  };
  if (!Array.isArray(rows) || rows.length !== batch.length) invalid();
  return batch.map(({ unitId, number }) => {
    const text = rows.find((row) => row?.id === number)?.text;
    if (typeof text !== 'string' || !text.trim() || text.length > 20000) invalid();
    return { unitId, translation: text.trim(), revision: 0 };
  });
}
const fa = (n) => n.toLocaleString('fa');

function agentPrompt(book, scope, { start, end }) {
  const sections = end === start + 1 ? String(end) : (start + 1) + ' تا ' + end;
  return [
    `با ابزارهای MCP لوما، بندهای ترجمه‌نشدهٔ ${JSON.stringify(scope)} در کتاب ${JSON.stringify(book.title)} را به فارسی ترجمه کن و در لوما ذخیره کن. واژه‌نامهٔ کتاب را رعایت کن و ترجمه‌های موجود را حفظ کن.`,
    'بخش ' + sections + ' | bookId: ' + book.id.slice(0, 16),
  ].join('\n');
}

export function setupTranslation({ $, db, current, notify, call, show }) {
  let revision = 0,
    runId = 0,
    stop = false,
    running = false,
    modified = false,
    runBook = null,
    runPart = 0;
  const ui = $('translatePane');
  const dialog = $('assistant');
  const prompt = $('mcpTranslationPrompt');
  const copyPrompt = $('copyMcpTranslation');
  const feedback = $('mcpTranslationFeedback');
  const access = $('mcpTranslationAccess');
  const accessText = $('mcpTranslationAccessText');
  let accessCheck = 0;
  async function checkTranslationAccess() {
    const check = ++accessCheck;
    const id = current().active.id;
    let message = '';
    try {
      const state = await call(window.luma.index({ action: 'status' }));
      const book = state.items.find((item) => item.id === id);
      if (!state.enabled) message = 'اتصال MCP خاموش است. آن را در تنظیمات MCP روشن کنید.';
      else if (!book?.shared) message = 'ایجنت به این کتاب دسترسی ندارد. در بخش منابع MCP، کتاب را به اشتراک بگذارید و «خواندن و افزودن ترجمه» را فعال کنید.';
      else if (!book.translations) message = 'در بخش منابع MCP، مجوز «خواندن و افزودن ترجمه» را برای این کتاب فعال کنید.';
    } catch {
      message = 'بررسی دسترسی کتاب به MCP انجام نشد. دوباره تلاش کنید.';
    }
    if (check !== accessCheck || current().active?.id !== id) return false;
    accessText.textContent = message;
    access.hidden = !message;
    return !message;
  }
  function setAgentMode(agent) {
    accessCheck++;
    access.hidden = true;
    if (agent) void checkTranslationAccess();
    $('translationAI').setAttribute('aria-pressed', String(!agent));
    $('translationMCP').setAttribute('aria-pressed', String(agent));
    $('mcpTranslation').hidden = !agent;
    $('providerRow').hidden = $('notice').hidden = $('generate').hidden = agent;
    $('actions').hidden = agent && !$('answer').value;
  }
  $('translationAI').onclick = () => setAgentMode(false);
  $('translationMCP').onclick = () => setAgentMode(true);
  function clearAgentPrompt() {
    prompt.value = '';
    $('mcpTranslationScope').textContent = '';
    feedback.textContent = '';
    copyPrompt.disabled = true;
  }
  copyPrompt.onclick = async () => {
    const value = prompt.value;
    if (!value || !(await checkTranslationAccess()) || value !== prompt.value) return;
    try {
      const result = await window.luma.copyText(value);
      if (!result || result.error) throw Error();
      if (prompt.value === value) feedback.textContent = 'پرامپت کپی شد.';
    } catch {
      if (prompt.value !== value) return;
      prompt.focus();
      prompt.select();
      feedback.textContent = 'متن انتخاب شد. با میان‌بر کپی آن را بردارید.';
    }
  };
  $('saveTerms').onclick = async () => {
    try {
      await translation(current().active.id, 'setTerms', { body: $('terms').value });
      notify('واژه‌نامه برای این کتاب ذخیره شد.');
    } catch (error) {
      notify(error.message);
    }
  };
  function reset() {
    revision++;
    modified = false;
    $('terms').value = '';
    $('termsPanel').open = false;
    setAgentMode(false);
    clearAgentPrompt();
    $('oldTranslation').open = false;
    $('oldTranslation').hidden = true;
    $('translationStatus').textContent = '';
    $('trScope').value = 'part';
    $('trScope').hidden = true;
    $('trEnd').hidden = true;
  }
  async function range() {
    const { source } = current();
    const part = Number($('part').value);
    if ($('trScope').value === 'chapter') return source.chapter(part);
    if ($('trScope').value === 'range')
      return { start: part, end: Math.max(part + 1, Number($('trEnd').value) + 1) };
    return { start: part, end: part + 1 };
  }
  function preview(rows) {
    const value = rows
      .filter((r) => r.translation)
      .map((r) => r.translation)
      .join('\n\n');
    $('answer').value = value;
    $('answer').disabled = false;
    $('copy').hidden = $('export').hidden = !value;
    $('actions').hidden = !$('mcpTranslation').hidden && !value;
  }
  async function load(service, initial = false) {
    const version = ++revision;
    const { active, source } = current();
    const part = Number($('part').value);
    const pdf = active.format === 'PDF';
    if (running) {
      $('generate').disabled = false;
      $('generate').textContent = 'توقف';
      return;
    }
    clearAgentPrompt();
    $('generate').disabled = true;
    $('job').textContent = 'در حال خواندن ترجمه‌ها…';
    try {
      const [rows, chapter, terms] = await Promise.all([
        readPage(active, source, part),
        source.chapter?.(part),
        initial ? translation(active.id, 'terms') : null,
      ]);
      if (version !== revision || !dialog.open) return;
      if (initial) $('terms').value = terms;
      const isChapter = chapter && chapter.end - chapter.start > 1;
      $('trScope').hidden = !pdf;
      $('trScope').options[1].hidden = !isChapter;
      if (initial || ($('trScope').value === 'chapter' && !isChapter))
        $('trScope').value = isChapter ? 'chapter' : 'part';
      $('trScope').options[1].textContent = isChapter
        ? 'این فصل · ' + fa(chapter.start + 1) + ' تا ' + fa(chapter.end)
        : 'این فصل';
      const last = $('trEnd');
      if (initial || Number(last.value) < part || !last.options.length) {
        last.replaceChildren(...source.labels.map((label, i) => new Option('تا ' + label, i)));
        last.value = part;
      }
      last.hidden = $('trScope').value !== 'range';
      if (!last.hidden) for (const option of last.options) option.disabled = Number(option.value) < part;
      const selected = await range();
      if (version !== revision || !dialog.open) return;
      const multiple = selected.end - selected.start > 1;
      const scope = selected.label || (multiple
        ? source.labels[selected.start] + ' تا ' + source.labels[selected.end - 1]
        : source.labels[selected.start]);
      $('mcpTranslationScope').textContent = scope;
      prompt.value = agentPrompt(active, scope, selected);
      copyPrompt.disabled = false;
      const done = rows.filter((r) => r.translation).length;
      const stats = multiple ? await translation(active.id, 'progress') : [];
      const complete = multiple
        ? stats.filter((r) => r.part >= selected.start && r.part < selected.end && r.total === r.done)
            .length ===
          selected.end - selected.start
        : done === rows.length;
      const prefix = active.id + ':' + part + ':translate:';
      const old = await db.getAll('drafts', IDBKeyRange.bound(prefix, prefix + '\uffff'));
      if (version !== revision || !dialog.open) return;
      $('oldText').textContent = old
        .map((d) => d.text)
        .filter(Boolean)
        .join('\n\n———\n\n');
      $('oldTranslation').hidden = !$('oldText').textContent;
      $('translationStatus').textContent = rows.length
        ? (pdf ? 'این صفحه' : 'این بخش') + ' · ' + fa(done) + ' از ' + fa(rows.length) + ' بند ترجمه شده'
        : 'این بخش متن قابل استخراج ندارد.';
      $('notice').textContent =
        'فقط متن بندهای خالی ' +
        (multiple ? 'در ' + fa(selected.end - selected.start) + ' صفحه' : 'این بخش') +
        ' و واژه‌نامه به ' +
        service.id +
        ' فرستاده می‌شود. ترجمهٔ قبلی حفظ می‌شود.';
      $('generate').disabled = complete;
      $('generate').textContent = complete
        ? 'کامل شده'
        : !service.connected
          ? 'اتصال به سرویس'
          : done
            ? 'ادامهٔ ترجمه'
            : 'شروع ترجمه';
      $('job').textContent = '';
      preview(rows);
    } catch (error) {
      if (version === revision) $('job').textContent = error.message;
    }
  }
  async function generate(service) {
    if (running) {
      cancel();
      return;
    }
    const { active, source } = current();
    const selected = await range();
    if (
      selected.end - selected.start > 1 &&
      !confirm(
        'بندهای ترجمه‌نشدهٔ صفحهٔ ' +
          fa(selected.start + 1) +
          ' تا ' +
          fa(selected.end) +
          ' به ' +
          service.id +
          ' فرستاده شوند؟ این کار ممکن است هزینه داشته باشد.',
      )
    )
      return;
    if (!dialog.open || $('generate').hidden) return;
    const run = ++runId;
    running = true;
    runBook = active;
    runPart = Number($('part').value);
    stop = false;
    const controls = [
      'translationAI',
      'translationMCP',
      'engine',
      'part',
      'configure',
      'terms',
      'saveTerms',
      'trScope',
      'trEnd',
    ];
    for (const id of controls) $(id).disabled = true;
    $('generate').textContent = 'توقف';
    const guard = () => {
      if (stop || run !== runId)
        throw Error('پردازش متوقف شد. بندهای ذخیره‌شده باقی ماندند.');
    };
    let message = '',
      saved = 0,
      empty = 0;
    try {
      const glossary = $('terms').value.trim();
      await translation(active.id, 'setTerms', { body: glossary });
      $('translationProgress').hidden = false;
      $('translationBar').removeAttribute('value');
      $('translationPercent').textContent = '';
      $('translationProgressDetail').textContent = 'در حال آماده‌سازی متن…';
      const pages = [];
      for (let part = selected.start; part < selected.end; part++) {
        guard();
        pages.push(await readPage(active, source, part));
      }
      const total = pages.reduce((count, rows) => count + rows.filter((row) => !row.translation).length, 0);
      const updateProgress = () => {
        const percent = total ? Math.round((saved / total) * 100) : 100;
        $('translationBar').value = percent;
        $('translationPercent').textContent = fa(percent) + '٪';
        $('translationProgressDetail').textContent = fa(saved) + ' از ' + fa(total) + ' بند ترجمه شد';
      };
      updateProgress();
      for (let part = selected.start; part < selected.end; part++) {
        guard();
        const rows = pages[part - selected.start];
        if (!rows.length) empty++;
        const missing = rows.filter((r) => !r.translation);
        while (missing.length) {
          guard();
          const batch = [];
          let length = 0;
          while (missing.length && batch.length < 12 && length + missing[0].source.length <= 3500) {
            const unit = missing.shift();
            length += unit.source.length;
            batch.push(unit);
          }
          $('job').textContent =
            source.labels[part] + ' · ترجمهٔ بند ' + fa(batch[0].number) + ' از ' + fa(rows.length);
          const input = JSON.stringify({
            glossary,
            units: batch.map((r) => ({ id: r.number, source: r.source })),
          });
          const result = await call(window.luma.generate(service.id, 'translateUnits', input));
          guard();
          const entries = decode(result, batch);
          await translation(active.id, 'save', {
            part,
            entries,
            origin: service.id + ' · ' + service.model,
          });
          saved += entries.length;
          updateProgress();
          modified = true;
          batch.forEach((unit, i) => (unit.translation = entries[i].translation));
        }
      }
      message =
        fa(saved) + ' بند در کتاب ذخیره شد.' + (empty ? ' ' + fa(empty) + ' صفحه بدون لایهٔ متن بود.' : '');
    } catch (error) {
      message = error.message;
    } finally {
      running = false;
      $('translationProgress').hidden = true;
      for (const id of controls) $(id).disabled = false;
      if (dialog.open) {
        await load(service);
        $('job').textContent = message;
      } else notify(message);
    }
  }
  function cancel() {
    stop = true;
    window.luma.stop();
  }
  dialog.addEventListener('close', () => {
    if (modified && !running && !ui.hidden && $('settings').hidden && !dialog.open) {
      modified = false;
      show('fa', Number($('part').value));
    }
  });
  return {
    reset,
    load,
    generate,
    cancel,
    get busy() {
      return running;
    },
    get book() {
      return runBook;
    },
    get part() {
      return runPart;
    },
  };
}
