import { legacyEntries, readPage, translation } from './translation-source.js';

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
export function setupTranslation({ $, db, current, notify, call, show }) {
  let revision = 0,
    runId = 0,
    stop = false,
    running = false,
    modified = false;
  const ui = $('translatePane');
  const dialog = $('assistant');
  function changePage() {
    const part = Number($('part').value);
    modified = false;
    dialog.close();
    show('fa', part);
  }
  let lastService;
  $('importTranslation').onclick = () => $('translatedFile').click();
  $('translatedFile').onchange = async () => {
    const file = $('translatedFile').files[0];
    $('translatedFile').value = '';
    if (!file || running) return;
    const { active, source } = current();
    const part = Number($('part').value);
    const version = revision;
    try {
      const entries = await legacyEntries(file, active, source, part);
      if (version !== revision || !dialog.open || running) return;
      if (!entries.length) return notify('بند تازه‌ای برای افزودن وجود ندارد.');
      if (
        !confirm(
          fa(entries.length) +
            ' بند فارسی به «' +
            source.labels[part] +
            '» افزوده شود؟ مطمئن شوید فایل مربوط به همین نسخه است. ترجمه‌های موجود حفظ می‌شوند.',
        )
      )
        return;
      await translation(active.id, 'save', { part, entries, origin: 'ورود از فایل' });
      modified = true;
      await load(lastService);
      $('job').textContent = fa(entries.length) + ' بند از فایل وارد شد.';
    } catch (error) {
      notify(error.message);
    }
  };
  $('readTranslation').onclick = changePage;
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
    $('oldTranslation').open = false;
    $('oldTranslation').hidden = true;
    $('translationStatus').textContent = '';
    $('translationPreview').textContent = '';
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
    $('translationPreview').textContent = value.slice(0, 320) + (value.length > 320 ? '…' : '');
    $('copy').hidden = $('export').hidden = !value;
    $('translationPreview').hidden = !value;
    $('readTranslation').textContent = value ? 'مطالعهٔ فارسی' : 'ترجمهٔ دستی';
    $('readTranslation').disabled = !rows.length || running;
  }
  async function load(service, initial = false) {
    const version = ++revision;
    const { active, source } = current();
    const part = Number($('part').value);
    const pdf = active.format === 'PDF';
    lastService = service;
    $('importTranslation').hidden = pdf;
    $('generate').disabled = true;
    $('readTranslation').disabled = true;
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
      const multiple = selected.end - selected.start > 1;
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
    if (!dialog.open) return;
    const run = ++runId;
    running = true;
    stop = false;
    const controls = [
      'engine',
      'part',
      'configure',
      'terms',
      'saveTerms',
      'trScope',
      'trEnd',
      'readTranslation',
      'importTranslation',
    ];
    for (const id of controls) $(id).disabled = true;
    $('generate').textContent = 'توقف';
    const guard = () => {
      if (stop || run !== runId || !dialog.open || current().active !== active)
        throw Error('پردازش متوقف شد. بندهای ذخیره‌شده باقی ماندند.');
    };
    let message = '',
      saved = 0,
      empty = 0;
    try {
      const glossary = $('terms').value.trim();
      await translation(active.id, 'setTerms', { body: glossary });
      for (let part = selected.start; part < selected.end; part++) {
        guard();
        const rows = await readPage(active, source, part);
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
          modified = true;
          batch.forEach((unit, i) => (unit.translation = entries[i].translation));
          if (part === Number($('part').value)) preview(rows);
        }
      }
      message =
        fa(saved) + ' بند در کتاب ذخیره شد.' + (empty ? ' ' + fa(empty) + ' صفحه بدون لایهٔ متن بود.' : '');
    } catch (error) {
      message = error.message;
    } finally {
      running = false;
      for (const id of controls) $(id).disabled = false;
      if (dialog.open) {
        await load(service);
        $('job').textContent = message;
      }
    }
  }
  function cancel() {
    stop = true;
    window.luma.stop();
  }
  dialog.addEventListener('close', () => {
    if (modified && !ui.hidden && $('settings').hidden && !dialog.open) {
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
  };
}
