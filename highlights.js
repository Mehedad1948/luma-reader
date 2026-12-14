import { Copy, Trash2, Check, Share2, createElement } from 'lucide';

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

export function setupHighlights({ $, current, node, button, panel, notify, share, update, openPart }) {
  const page = $('page'),
    view = $('viewport'),
    bar = $('selectionBar');
  let index,
    focusNote,
    draft,
    hideTimer,
    dragging = false,
    frame;
  const painted = new Map();
  const byNote = new Map();
  const byElement = new Map();
  function hide() {
    clearTimeout(hideTimer);
    hideTimer = 0;
    bar.hidden = true;
    focusNote = draft = null;
  }
  function reset() {
    hide();
    index = null;
    byElement.clear();
    painted.clear();
    byNote.clear();
    cancelAnimationFrame(frame);
    for (const color in colors) CSS.highlights.delete(color);
  }
  function paint() {
    const { active } = current();
    byElement.clear();
    painted.clear();
    byNote.clear();
    const groups = new Map();
    for (const color in colors) CSS.highlights.delete(color);
    for (const note of active.notes || []) {
      if (note.part !== active.position) continue;
      index ??= indexPage(page);
      const ranges = (note.parts || [note]).flatMap(index.resolve);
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
    index ??= indexPage(page);
    const parts = index.selected(range);
    if (!parts.length) return;
    const text = page.querySelector('.translated-page')
      ? parts.map((p) => p.text).join('\n')
      : sel.toString();
    return { part: active.position, parts, text };
  }
  function saveChange() {
    hide();
    getSelection().removeAllRanges();
    paint();
    update(current().active);
  }
  function apply(color) {
    const { active } = current();
    if (!active) return;
    if (focusNote) focusNote.color = color;
    else if (draft) {
      const notes = (active.notes ??= []);
      const same = notes.find(
        (n) =>
          n.part === draft.part &&
          n.text === draft.text &&
          (n.parts
            ? JSON.stringify(n.parts) === JSON.stringify(draft.parts)
            : draft.parts.length === 1 &&
              draft.parts[0].key === 'source' &&
              n.start === draft.parts[0].start &&
              n.end === draft.parts[0].end),
      );
      if (same) same.color = color;
      else notes.push({ ...draft, color });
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
  const copyButton = button('کپی متن', () => copy((focusNote || draft).text), Copy, 'copyText');
  copyButton.append('کپی');
  const erase = button('حذف هایلایت', () => remove(focusNote), Trash2, 'eraseNote');
  bar.append(copyButton);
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
    const { active, source } = current();
    draft = selection();
    focusNote = null;
    if (draft) return apply('notes');
    hide();
    const rows = (active.notes || []).map((note) => {
      const row = node('div', 'row noteItem');
      const go = button(
        source.labels[note.part],
        async () => {
          $('panel').close();
          await openPart(
            note.part,
            note.parts?.some((p) => p.key !== 'source'),
          );
          const range = byNote.get(note)?.find((r) => r.getClientRects().length);
          if (!range) return notify('متن این هایلایت تغییر کرده است.');
          view.scrollTop += range.getBoundingClientRect().top - view.getBoundingClientRect().top - 85;
        },
        null,
        'result',
      );
      const excerpt = node('small', '', note.text.slice(0, 170));
      excerpt.dir = 'auto';
      go.append(excerpt);
      row.dataset.color = colorOf(note);
      row.append(
        go,
        button('کپی متن', () => copy(note.text), Copy),
        button(
          'حذف هایلایت',
          () => {
            remove(note);
            row.remove();
          },
          Trash2,
          'danger',
        ),
      );
      return row;
    });
    panel(
      'هایلایت‌ها',
      node(
        'p',
        'hint',
        'بخشی از متن را انتخاب کنید و رنگ دلخواه را بزنید. برای تغییر رنگ، نشانگر را روی هایلایت ببرید.',
      ),
      ...rows,
    );
  };
  return {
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
