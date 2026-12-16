export function setupReading({ $, current, render, fa }) {
  const view = $('viewport'),
    page = $('page'),
    slider = $('seek'),
    where = $('where');
  let whole = localStorage.seekScale === 'book',
    scope,
    drag = false;
  const span = () => Math.max(0, view.scrollHeight - view.clientHeight);
  const fraction = () => (span() ? Math.max(0, Math.min(1, view.scrollTop / span())) : 1);
  const percent = (value) => fa(Math.round(value * 100)) + '٪';
  const localLabel = () => (current().format === 'PDF' && scope.end - scope.start === 1 ? 'صفحه' : 'فصل');
  function showProgress(value) {
    const text = percent(value);
    const label = (whole ? 'کتاب' : localLabel()) + ' ' + text;
    if (where.textContent !== label) where.textContent = label;
    slider.style.setProperty('--progress', Math.max(0, Math.min(1, value)) * 100 + '%');
    slider.setAttribute('aria-valuetext', text);
  }
  function refresh() {
    const book = current();
    if (!book || !scope || drag) return;
    const pos = book.position + fraction();
    const value = whole ? pos / book.count : (pos - scope.start) / (scope.end - scope.start);
    const caption = localLabel();
    const location =
      (book.format === 'PDF' ? 'صفحهٔ ' : 'بخش ') + fa(book.position + 1) + ' از ' + fa(book.count);
    where.dataset.scale = whole ? 'book' : 'part';
    where.title = location + '، ' + (whole ? 'تغییر به پیشرفت ' + caption : 'تغییر به پیشرفت کل کتاب');
    slider.setAttribute('aria-label', whole ? 'موقعیت در کل کتاب' : 'موقعیت در ' + caption);
    slider.value = Math.round(value * Number(slider.max));
    showProgress(value);
    slider.disabled = !whole && scope.end - scope.start === 1 && !span();
    slider.title = slider.disabled ? 'تمام متن در همین نما دیده می‌شود' : slider.getAttribute('aria-label');
  }
  function begin() {
    const book = current();
    drag = false;
    scope = { start: book.position, end: book.position + 1 };
    slider.disabled = true;
  }
  function destination() {
    const book = current();
    const { start, end } = whole ? { start: 0, end: book.count } : scope;
    const pos = start + (Number(slider.value) / Number(slider.max)) * (end - start);
    const index = Math.min(end - 1, Math.floor(pos));
    return { index, offset: pos - index };
  }
  where.onclick = () => {
    whole = !whole;
    localStorage.seekScale = whole ? 'book' : 'part';
    drag = false;
    refresh();
  };
  slider.oninput = () => {
    drag = true;
    const { index, offset } = destination();
    if (index === current().position) view.scrollTop = offset * span();
    showProgress(Number(slider.value) / Number(slider.max));
  };
  slider.onchange = () => {
    drag = false;
    const { index, offset } = destination();
    if (index !== current().position) return render(index, offset);
    view.scrollTop = offset * span();
    refresh();
  };
  slider.onkeydown = (e) => {
    const dir = { ArrowLeft: 1, ArrowRight: -1, ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    const length = whole ? current().count : scope.end - scope.start;
    const step = Number(slider.max) * (length === 1 ? 0.02 : 1 / length);
    slider.value = Math.round(Number(slider.value) + dir * step);
    slider.onchange();
  };
  slider.onpointercancel = slider.onblur = () => {
    drag = false;
    refresh();
  };
  view.addEventListener('scroll', refresh);
  new ResizeObserver(refresh).observe(page);

  const popup = $('readingOptions'),
    width = $('columnWidth'),
    widthValue = $('widthValue');
  // Earlier versions wrote 780 on startup, even when the user never adjusted it.
  let legacyWidth = 0;
  if (localStorage.columnWidthPercent) {
    width.value = localStorage.columnWidthPercent;
  } else if (localStorage.columnWidth !== '780' || localStorage.widthChosen) {
    legacyWidth = Number(localStorage.columnWidth) || 0;
  }
  function applyWidth() {
    page.style.setProperty('--column', width.value + '%');
    const text = percent(Number(width.value) / 100);
    widthValue.textContent = text;
    width.setAttribute('aria-valuetext', text);
  }
  function saveWidth() {
    const before = span() ? fraction() : 0;
    legacyWidth = 0;
    localStorage.columnWidthPercent = width.value;
    applyWidth();
    view.scrollTop = before * span();
  }
  new ResizeObserver(() => {
    if (legacyWidth && view.clientWidth) {
      width.value = Math.round((legacyWidth / view.clientWidth) * 100);
      saveWidth();
    }
    refresh();
  }).observe(view);
  width.oninput = saveWidth;
  $('widthDefault').onclick = () => {
    width.value = width.defaultValue;
    saveWidth();
  };
  applyWidth();
  function position() {
    const button = $('readingButton').getBoundingClientRect();
    popup.style.left =
      Math.max(12, Math.min(button.left + button.width / 2 - 160, innerWidth - 332)) + 'px';
    popup.style.top = button.bottom + 8 + 'px';
    $('pdfWidthHint').hidden = current()?.format !== 'PDF';
  }
  popup.onbeforetoggle = (event) => {
    if (event.newState === 'open') position();
  };
  window.addEventListener('resize', () => {
    if (popup.matches(':popover-open')) position();
  });
  return {
    begin,
    refresh,
    chapter(range) {
      scope = range;
      refresh();
    },
  };
}
