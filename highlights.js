import { createElement } from './icons.js';
import { CopyLinearIcon as Copy } from '@solar-icons/js/linear/copy';
import { TrashBinTrashLinearIcon as Trash2 } from '@solar-icons/js/linear/trash-bin-trash';
import { CheckLinearIcon as Check } from '@solar-icons/js/linear/check';
import { ShareLinearIcon as Share2 } from '@solar-icons/js/linear/share';
import { NotebookLinearIcon as NotebookPen } from '@solar-icons/js/linear/notebook';
import { PenLinearIcon as Pencil } from '@solar-icons/js/linear/pen';

const colors = { notes: 'زرد', mint: 'سبز', sky: 'آبی', rose: 'صورتی', lilac: 'بنفش' };
const colorOf = (note) => (Object.hasOwn(colors, note?.color) ? note.color : 'notes');

// Source coordinates remain compatible with pre-0.7 notes. Translated lines have
// their own coordinate space, keyed by stable unit ID, independent of the UI.
function indexPage(page) {
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  const fields = new Map(),
    chunks = [];
  while (walker.nextNode()) {
    const n = walker.currentNode;
    const el = n.parentElement;
    if (!n.length || el.closest('.tr-actions')) continue;
    const line = el.closest('.tr-line');
    if (!line && el.closest('.tr-persian')) continue;
    const key = line?.dataset.unit || 'source';
    let field = fields.get(key);
    if (!field) {
      field = { text: '', chunks: [] };
      fields.set(key, field);
    }
    const chunk = { n, key, start: field.text.length, original: el.closest('.tr-original') };
    field.text += n.data;
    chunk.end = field.text.length;
    chunks.push(chunk);
    field.chunks.push(chunk);
  }
  function selected(range) {
    const parts = [];
    for (const c of chunks) {
      if (!range.intersectsNode(c.n) || c.original?.hidden) continue;
      const start = c.start + (range.startContainer === c.n ? range.startOffset : 0);
      const end = range.endContainer === c.n ? c.start + range.endOffset : c.end;
      if (end <= start) continue;
      const prev = parts.at(-1);
      if (prev?.key === c.key && prev.end === start) prev.end = end;
      else parts.push({ key: c.key, start, end });
    }
    for (const p of parts) p.text = fields.get(p.key).text.slice(p.start, p.end);
    return parts.filter((p) => p.text.trim());
  }
  function resolve({ key = 'source', start, end, text }) {
    const field = fields.get(key);
    if (!field) return [];
    if (field.text.slice(start, end) !== text) {
      // A translation was edited. Only recover a uniquely identifiable quote.
      start = field.text.indexOf(text);
      if (start < 0 || start !== field.text.lastIndexOf(text)) return [];
      end = start + text.length;
    }
    const ranges = [];
    let range;
    for (const c of field.chunks) {
      if (c.start >= end) break;
      if (c.end <= start) continue;
      // Never span generated controls or an intervening translated paragraph.
      if (!range || range.endContainer.nextSibling !== c.n) {
        range = new Range();
        range.setStart(c.n, Math.max(0, start - c.start));
        ranges.push(range);
      }
      range.setEnd(c.n, Math.min(end, c.end) - c.start);
    }
    return ranges;
  }
  return { selected, resolve };
}

export function setupHighlights({
  $, current, continuous, node, button, panel, notify, share, update, openPart, openHighlights, openNotes,
}) {
  const page = $('page'),
    view = $('viewport'),
    bar = $('selectionBar');
  let indices = new WeakMap(),
    focusNote,
    draft,
    hideTimer,
    dragging = false,
    frame;
  const painted = new Map();
  const byNote = new Map();
  const byElement = new Map();
  const highlightsPane = $('highlightsPane');
  let listRevision = 0;
  function hide() {
    clearTimeout(hideTimer);
    hideTimer = 0;
    bar.hidden = true;
    focusNote = draft = null;
  }
  function reset() {
    hide();
    indices = new WeakMap();
    byElement.clear();
    painted.clear();
    byNote.clear();
    cancelAnimationFrame(frame);
    for (const color in colors) CSS.highlights.delete(color);
  }
  function indexFor(root) {
    if (!indices.has(root)) indices.set(root, indexPage(root));
    return indices.get(root);
  }
  function paint() {
    const { active } = current();
    const pdf = continuous();
    byElement.clear();
    painted.clear();
    byNote.clear();
    const groups = new Map();
    for (const color in colors) CSS.highlights.delete(color);
    for (const note of active.notes || []) {
      const root = pdf ? pdf.rendered.get(note.part) : note.part === active.position && page;
      if (!root) continue;
      const ranges = (note.parts || [note]).flatMap(indexFor(root).resolve);
      byNote.set(note, ranges);
      const key = colorOf(note);
      if (!ranges.length) continue;
      if (!groups.has(key)) groups.set(key, new Highlight());
      for (const range of ranges) {
        groups.get(key).add(range);
        painted.set(range, note);
        const parent = range.startContainer.parentElement;
        if (!byElement.has(parent)) byElement.set(parent, []);
        byElement.get(parent).push(range);
      }
    }
    for (const [color, group] of groups) CSS.highlights.set(color, group);
  }
  function selection() {
    const { active } = current();
    const sel = getSelection();
    if (!active || sel.isCollapsed || !sel.rangeCount || !page.querySelector('article,.pdf')) return;
    const range = sel.getRangeAt(0);
    if (!page.contains(range.commonAncestorContainer)) return;
    const pdf = continuous();
    const ancestor = range.commonAncestorContainer;
    const slot = (ancestor instanceof Element ? ancestor : ancestor.parentElement).closest('[data-pdf-page]');
    const part = pdf ? Number(slot?.dataset.pdfPage) : active.position;
    const root = pdf ? pdf.rendered.get(part) : page;
    if (!root?.contains(ancestor)) return;
    const parts = indexFor(root).selected(range);
    if (!parts.length) return;
    const text = root.matches('.translated-page') || root.querySelector('.translated-page')
      ? parts.map((p) => p.text).join('\n')
      : sel.toString();
    return { part, parts, text };
  }
  function saveChange() {
    hide();
    getSelection().removeAllRanges();
    paint();
    update(current().active);
    if (!highlightsPane.hidden) drawHighlights();
    if (!$('notesPane').hidden) drawNotes();
  }
  function findHighlight(book, quote) {
    return (book.notes || []).find(
      (n) =>
        n.part === quote.part &&
        n.text === quote.text &&
        (n.parts
          ? JSON.stringify(n.parts) === JSON.stringify(quote.parts)
          : quote.parts.length === 1 &&
            quote.parts[0].key === 'source' &&
            n.start === quote.parts[0].start &&
            n.end === quote.parts[0].end),
    );
  }
  function apply(color) {
    const { active } = current();
    if (!active) return;
    if (focusNote) focusNote.color = color;
    else if (draft) {
      const same = findHighlight(active, draft);
      if (same) same.color = color;
      else (active.notes ??= []).push({ ...draft, color });
    } else return;
    saveChange();
  }
  function remove(note) {
    const { active } = current();
    active.notes = active.notes.filter((n) => n !== note);
    saveChange();
  }
  async function copy(text) {
    try {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        // Some desktop permission settings only allow copying during the copy event.
        const onCopy = (e) => {
          e.clipboardData.setData('text/plain', text);
          e.preventDefault();
        };
        document.addEventListener('copy', onCopy, { once: true });
        try {
          if (!document.execCommand('copy')) throw Error('Clipboard unavailable');
        } finally {
          document.removeEventListener('copy', onCopy);
        }
      }
      hide();
      getSelection().removeAllRanges();
      notify('متن کپی شد.');
    } catch {
      notify('کپی انجام نشد. از میان‌بر کپی استفاده کنید.');
    }
  }
  function editNote(quote, saved) {
    const { active } = current();
    if (!active || !quote) return;
    const existing = saved ? quote : findHighlight(active, quote);
    const excerpt = node('blockquote', 'note-editor-quote', quote.text);
    excerpt.dir = 'auto';
    const form = node('form', 'note-editor');
    const input = node('textarea');
    input.dir = 'auto';
    input.rows = 4;
    input.required = true;
    input.setAttribute('aria-label', 'متن یادداشت');
    input.placeholder = 'یادداشت خود را بنویسید…';
    input.value = existing?.comment || '';
    const actions = node('div', 'row');
    const save = button('ذخیرهٔ یادداشت', null, null, 'primary');
    save.type = 'submit';
    actions.append(save);
    if (existing?.comment) {
      const erase = button('حذف یادداشت', () => {
        delete existing.comment;
        $('panel').close();
        saveChange();
      }, null, 'danger');
      erase.type = 'button';
      actions.append(erase);
    }
    form.append(input, actions);
    form.onsubmit = (event) => {
      event.preventDefault();
      const comment = input.value.trim();
      if (!comment) {
        input.focus();
        return notify('متن یادداشت را وارد کنید.');
      }
      if (existing) existing.comment = comment;
      else (active.notes ??= []).push({ ...quote, comment });
      $('panel').close();
      saveChange();
      openNotes();
    };
    hide();
    getSelection().removeAllRanges();
    panel(existing?.comment ? 'ویرایش یادداشت' : 'افزودن یادداشت', excerpt, form);
    input.focus();
  }
  async function goTo(note) {
    const { active } = current();
    await openPart(note.part, note.parts?.some((part) => part.key !== 'source'));
    if (current().active !== active || active.position !== note.part) return;
    const range = byNote.get(note)?.find((item) => item.getClientRects().length);
    if (!range) return notify('محل متن انتخاب‌شده پیدا نشد.');
    const target = view.scrollTop + range.getBoundingClientRect().top - view.getBoundingClientRect().top - 85;
    view.scrollTop = Math.max(continuous()?.top(note.part) ?? 0, target);
  }
  function markChapter(reveal = false) {
    const position = current().active.position;
    const groups = [...highlightsPane.children];
    const chapter = groups.find((group) => +group.dataset.start <= position && position < +group.dataset.end);
    highlightsPane.querySelector('[aria-current]')?.removeAttribute('aria-current');
    chapter?.querySelector('h3').setAttribute('aria-current', 'location');
    if (!reveal) return;
    const target = chapter || groups.find((group) => +group.dataset.start > position) || groups.at(-1);
    if (target)
      highlightsPane.scrollTop += target.getBoundingClientRect().top - highlightsPane.getBoundingClientRect().top - 12;
  }
  async function drawHighlights(reveal = false) {
    const { active, source } = current();
    const revision = ++listRevision;
    const notes = [...(active.notes || [])].sort((a, b) => a.part - b.part);
    const list = document.createDocumentFragment();
    let chapter, group;
    for (const note of notes) {
      if (!chapter || note.part >= chapter.end) {
        const label = source.labels[note.part];
        chapter = source.chapter
          ? await source.chapter(note.part)
          : { start: note.part, end: note.part + 1, label };
        if (revision !== listRevision || current().active !== active || highlightsPane.hidden) return;
        group = node('section', 'highlight-chapter');
        group.dataset.start = chapter.start;
        group.dataset.end = chapter.end;
        const heading = node('h3');
        heading.append(node('bdi', '', chapter.label));
        group.append(heading);
        list.append(group);
      }
      const row = node('div', 'highlight-row');
      row.dataset.color = colorOf(note);
      const jump = node('button', 'highlight-jump');
      jump.onclick = () => goTo(note);
      const excerpt = node('span', 'highlight-excerpt', note.text);
      excerpt.dir = 'auto';
      jump.append(excerpt);
      if (chapter.end - chapter.start > 1)
        jump.append(node('small', '', source.labels[note.part]));
      row.append(
        jump,
        button('کپی متن', () => copy(note.text), Copy),
        button(note.comment ? 'حذف هایلایت و یادداشت' : 'حذف هایلایت', () => remove(note), Trash2, 'danger'),
      );
      group.append(row);
    }
    if (!list.childNodes.length)
      list.append(node('p', 'hint', 'برای افزودن هایلایت، بخشی از متن را انتخاب کنید و رنگی را بزنید.'));
    const offset = highlightsPane.scrollTop;
    highlightsPane.replaceChildren(list);
    highlightsPane.scrollTop = reveal ? 0 : offset;
    markChapter(reveal);
  }
  function drawNotes() {
    const { active, source } = current();
    const notes = (active?.notes || []).filter((note) => note.comment).sort((a, b) => a.part - b.part);
    const rows = notes.map((note) => {
      const row = node('div', 'reader-note');
      const jump = button(source.labels[note.part], () => goTo(note));
      const text = node('strong', 'reader-note-text', note.comment);
      const excerpt = node('small', 'reader-note-quote', note.text);
      const location = node('small', 'reader-note-location', source.labels[note.part]);
      for (const element of [text, excerpt, location]) element.dir = 'auto';
      jump.setAttribute('aria-label', 'رفتن به محل یادداشت «' + note.comment + '»');
      jump.replaceChildren(text, excerpt, location);
      row.append(jump, button('ویرایش یادداشت', () => editNote(note, true), Pencil, 'reader-note-edit'));
      return row;
    });
    if (!rows.length)
      rows.push(node('p', 'hint', 'متنی را انتخاب کنید و دکمهٔ افزودن یادداشت را بزنید.'));
    $('notesPane').replaceChildren(...rows);
  }
  const copyButton = button('کپی متن', () => copy((focusNote || draft).text), Copy, 'copyText');
  const noteButton = button(
    'افزودن یادداشت',
    () => editNote(focusNote || draft, !!focusNote),
    NotebookPen,
    'addNote',
  );
  const erase = button('حذف هایلایت', () => remove(focusNote), Trash2, 'eraseNote');
  bar.append(copyButton, noteButton);
  for (const [key, name] of Object.entries(colors)) {
    const swatch = button('هایلایت ' + name, () => apply(key), null, 'swatch');
    swatch.dataset.color = key;
    swatch.replaceChildren(createElement(Check));
    bar.append(swatch);
  }
  const shareButton = button(
    'اشتراک‌گذاری به‌صورت تصویر',
    () => {
      const quote = focusNote || draft;
      if (!quote) return;
      share(quote.text, current().active?.title || '');
      hide();
      getSelection().removeAllRanges();
    },
    Share2,
    'shareText',
  );
  bar.append(shareButton, erase);
  bar.onmousedown = (e) => e.preventDefault();
  bar.onpointerenter = () => {
    clearTimeout(hideTimer);
    hideTimer = 0;
  };
  const leave = () => {
    clearTimeout(hideTimer);
    if (focusNote) hideTimer = setTimeout(hide, 260);
  };
  bar.onpointerleave = leave;
  function show(rect, note = null) {
    if (!rect) return hide();
    clearTimeout(hideTimer);
    hideTimer = 0;
    focusNote = note;
    noteButton.title = note?.comment ? 'ویرایش یادداشت' : 'افزودن یادداشت';
    noteButton.setAttribute('aria-label', noteButton.title);
    erase.title = note?.comment ? 'حذف هایلایت و یادداشت' : 'حذف هایلایت';
    erase.setAttribute('aria-label', erase.title);
    erase.hidden = !note;
    for (const el of bar.querySelectorAll('.swatch'))
      el.setAttribute('aria-pressed', String(!!note && colorOf(note) === el.dataset.color));
    bar.hidden = false;
    const w = bar.offsetWidth,
      h = bar.offsetHeight;
    const bounds = view.getBoundingClientRect();
    const center = rect.left + rect.width / 2;
    const left = Math.max(8, Math.min(center - w / 2, innerWidth - w - 8));
    const below = rect.top - h - 10 < bounds.top;
    bar.classList.toggle('below', below);
    bar.style.setProperty('--tip', Math.max(18, Math.min(center - left, w - 18)) + 'px');
    bar.style.left = left + 'px';
    bar.style.top =
      Math.max(bounds.top, Math.min(bounds.bottom - h, below ? rect.bottom + 9 : rect.top - h - 9)) + 'px';
  }
  function refreshSelection() {
    if (dragging || document.querySelector('dialog[open]')) return hide();
    draft = selection();
    if (!draft) return hide();
    const bounds = view.getBoundingClientRect();
    const rects = [...getSelection().getRangeAt(0).getClientRects()];
    show(rects.find((r) => r.width > 0 && r.top >= bounds.top - 1 && r.top < bounds.bottom));
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(refreshSelection);
  }
  document.addEventListener('selectionchange', schedule);
  document.addEventListener('pointerdown', (e) => {
    if (bar.contains(e.target)) return;
    dragging = page.contains(e.target);
    hide();
  });
  document.addEventListener('pointerup', () => {
    if (dragging) {
      dragging = false;
      schedule();
    }
  });
  document.addEventListener('pointercancel', () => {
    dragging = false;
    hide();
  });
  view.addEventListener('scroll', hide);
  window.addEventListener('resize', hide);
  window.addEventListener('blur', hide);
  view.onpointerleave = leave;
  view.onpointermove = (e) => {
    if (dragging || e.buttons || draft || !painted.size || $('readingOptions').matches(':popover-open'))
      return;
    const x = e.clientX,
      y = e.clientY;
    // Hit-test in CSS pixels. Chromium's native highlight lookup can miss
    // ranges under display scaling. Each range stays within one parent.
    const element = document.elementFromPoint(x, y);
    const candidates =
      byElement.get(element) ||
      byElement.get(document.caretPositionFromPoint(x, y)?.offsetNode.parentElement) ||
      [];
    for (const range of candidates) {
      const note = painted.get(range);
      if (!note) continue;
      const rect = [...range.getClientRects()].find(
        (r) => r.left <= x && x <= r.right && r.top <= y && y <= r.bottom,
      );
      if (rect) {
        clearTimeout(hideTimer);
        hideTimer = 0;
        if (focusNote !== note) show({ ...rect.toJSON(), left: x, width: 0 }, note);
        return;
      }
    }
    if (focusNote && !hideTimer) leave();
  };
  $('highlight').onmousedown = (e) => e.preventDefault();
  $('highlight').onclick = () => {
    draft = selection();
    focusNote = null;
    if (draft) return apply('notes');
    hide();
    openHighlights();
  };
  return {
    drawHighlights,
    markChapter,
    drawNotes,
    paint,
    reset,
    dismiss() {
      if (bar.hidden) return false;
      hide();
      getSelection().removeAllRanges();
      return true;
    },
  };
}
