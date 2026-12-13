import { epubGroups, readPage, translation } from './translation-source.js';

export function setupBilingual({ $, node, current, render, notify, fa }) {
  let signature = '',
    editing = null;
  const mode = $('languageMode');
  function button(text, action) {
    const button = node('button', 'tr-action', text);
    button.onclick = action;
    return button;
  }
  async function switchTo(value, part) {
    const { active } = current();
    if (!active) return;
    active.language = value;
    await render(
      part ?? active.position,
      part === undefined || part === active.position ? active.offset : 0,
    );
  }
  mode.onchange = () => switchTo(mode.value);
  $('trCount').onclick = () => $('ai').click();
  $('translationEdit').querySelector('.close').onclick = () => $('translationEdit').close();
  function edit(unit, book, part) {
    editing = { unit, book, part };
    $('trOriginal').textContent = unit.source;
    $('trInput').value = unit.translation || '';
    $('trOrigin').textContent = unit.origin
      ? 'آخرین تغییر · ' + (unit.origin === 'manual' ? 'ویرایش دستی' : unit.origin)
      : 'بند بدون ترجمه';
    $('translationEdit').showModal();
    $('trInput').focus();
  }
  $('translationForm').onsubmit = async (e) => {
    e.preventDefault();
    const { unit, book, part } = editing;
    const value = $('trInput').value.trim();
    if (!value) return notify('متن ترجمه را وارد کنید.');
    $('saveUnit').disabled = true;
    try {
      await translation(book.id, 'save', {
        part,
        origin: 'manual',
        entries: [{ unitId: unit.unitId, revision: unit.revision, translation: value }],
      });
      $('translationEdit').close();
      if (current().active === book && book.position === part) await render(part, book.offset);
      notify('ترجمه روی همین کتاب ذخیره شد.');
    } catch (error) {
      notify(error.message);
    } finally {
      $('saveUnit').disabled = false;
    }
  };
  function decorate(root, groups, units, book, part, language, pdf) {
    let pos = 0;
    for (const group of groups) {
      const rows = units.slice(pos, pos + group.texts.length);
      pos += rows.length;
      const wrap = node('span', 'tr-group');
      group.nodes[0].before(wrap);
      const original = node('span', 'tr-original');
      original.dir = 'auto';
      original.append(...group.nodes);
      const translated = node('span', 'tr-persian');
      translated.dir = 'rtl';
      const actions = node('span', 'tr-actions');
      const complete = rows.every((r) => r.translation);
      for (const row of rows) {
        const line = node(
          'span',
          row.translation ? 'tr-line' : 'tr-line untranslated',
          row.translation || row.source,
        );
        line.dir = row.translation ? 'rtl' : 'auto';
        translated.append(line, ' ');
        const label =
          (row.translation ? 'ویرایش' : 'افزودن ترجمه') + (rows.length > 1 ? ' ' + fa(row.number) : '');
        actions.append(button(label, () => edit(row, book, part)));
      }
      if (!pdf && complete) {
        original.hidden = language === 'fa';
        const toggle = button(original.hidden ? 'متن اصلی' : 'بستن متن اصلی', () => {
          original.hidden = !original.hidden;
          toggle.textContent = original.hidden ? 'متن اصلی' : 'بستن متن اصلی';
          toggle.setAttribute('aria-expanded', String(!original.hidden));
        });
        toggle.setAttribute('aria-expanded', String(!original.hidden));
        actions.prepend(toggle);
      } else original.hidden = true;
      wrap.append(translated, actions, original);
    }
    root.dir = 'rtl';
    root.classList.add('translated-page');
  }
  const stamp = (rows) => rows.reduce((n, r) => n + r.revision, 0);
  async function page(book, source, part, width, originalOnly) {
    const pdf = book.format === 'PDF';
    let rows = await translation(book.id, 'read', { part }).catch(() => []);
    const language = originalOnly
      ? 'source'
      : book.language || (rows.some((r) => r.translation) ? 'fa' : 'source');
    const original = language === 'source';
    let root;
    if (!pdf || original || language === 'both') root = await source.section(part, width);
    if (!original) {
      const article = pdf ? node('article') : root;
      const groups = pdf ? null : epubGroups(article);
      try {
        rows = await readPage(book, source, part, groups);
      } catch (error) {
        notify(error.message);
        return { root: root || (await source.section(part, width)), language: 'source', rows: [] };
      }
      if (!rows.length) {
        if (!root) root = await source.section(part, width);
        return { root, language: 'source', rows };
      }
      if (pdf) {
        const pageGroups = rows.map((row) => {
          const p = node('p', '', row.source);
          article.append(p);
          return { texts: [row.source], nodes: [...p.childNodes] };
        });
        decorate(article, pageGroups, rows, book, part, language, true);
        if (language === 'both') {
          const container = node('div', 'pdf-bilingual');
          container.append(article, root);
          root = container;
        } else root = article;
      } else decorate(article, groups, rows, book, part, language, false);
    }
    return { root, language, rows };
  }
  function show({ language, rows }) {
    signature = stamp(rows);
    mode.value = language;
    const count = rows.filter((r) => r.translation).length;
    $('trCount').hidden = !rows.length;
    $('trCount').textContent = fa(count) + ' از ' + fa(rows.length) + ' ترجمه';
    $('trCount').title = 'ترجمهٔ بخش فعلی';
    $('highlight').disabled = language !== 'source';
    $('highlight').title =
      language === 'source'
        ? 'هایلایت متن انتخاب‌شده یا مرور هایلایت‌ها'
        : 'برای هایلایت، حالت متن اصلی را انتخاب کنید.';
  }
  async function refresh() {
    const { active, source } = current();
    if (!active || !source || document.querySelector('dialog[open]')) return;
    const part = active.position;
    const rows = await translation(active.id, 'read', { part });
    if (
      current().active === active &&
      active.position === part &&
      signature !== stamp(rows) &&
      !document.querySelector('dialog[open]')
    ) {
      await render(part, active.offset);
      notify('ترجمهٔ تازه در کتاب ثبت شد.');
    }
  }
  window.addEventListener('focus', () => refresh().catch(() => {}));
  return { page, show, switchTo, refresh };
}
