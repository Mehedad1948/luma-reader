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
  function label(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }
  function refresh() {
    const book = current();
    if (!book || !scope || drag) return;
    const pos = book.position + fraction();
    const local = (pos - scope.start) / (scope.end - scope.start);
    const total = pos / book.count;
    const caption = book.format === 'PDF' && scope.end - scope.start === 1 ? 'صفحه' : 'فصل';
    label($('partProgress'), caption + ' ' + percent(local));
    label($('bookProgress'), 'کتاب ' + percent(total));
    where.dataset.scale = whole ? 'book' : 'part';
    where.title = whole ? 'تغییر به پیشرفت ' + caption : 'تغییر به پیشرفت کل کتاب';
    where.setAttribute(
      'aria-label',
      [
        $('locationLabel').textContent,
        $('partProgress').textContent,
        $('bookProgress').textContent,
        where.title,
      ].join('، '),
    );
    slider.setAttribute('aria-label', whole ? 'موقعیت در کل کتاب' : 'موقعیت در ' + caption);
    slider.value = Math.round((whole ? total : local) * Number(slider.max));
    slider.setAttribute('aria-valuetext', whole ? percent(total) : percent(local));
    slider.disabled = !whole && scope.end - scope.start === 1 && !span();
    slider.title = slider.disabled ? 'تمام متن در همین نما دیده می‌شود' : slider.getAttribute('aria-label');
  }
  function begin() {
    const book = current();
    drag = false;
    scope = { start: book.position, end: book.position + 1 };
    $('locationLabel').textContent =
      (book.format === 'PDF' ? 'صفحهٔ ' : 'بخش ') + fa(book.position + 1) + ' از ' + fa(book.count);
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
    const text = percent(Number(slider.value) / Number(slider.max));
    $(whole ? 'bookProgress' : 'partProgress').textContent =
      (whole ? 'کتاب ' : $('partProgress').textContent.split(' ')[0] + ' ') + text;
    slider.setAttribute('aria-valuetext', text);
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
  new ResizeObserver(refresh).observe(view);
  new ResizeObserver(refresh).observe(page);

  const popup = $('readingOptions'),
    width = $('columnWidth');
  width.value = localStorage.columnWidth || '780';
  function applyWidth() {
    const before = span() ? fraction() : 0;
    page.style.setProperty('--column', width.value + 'px');
    $('widthValue').textContent = fa(Number(width.value)) + ' پیکسل';
    width.setAttribute('aria-valuetext', $('widthValue').textContent);
    localStorage.columnWidth = width.value;
    if (current()) view.scrollTop = before * span();
  }
  width.oninput = applyWidth;
  $('widthDefault').onclick = () => {
    width.value = 780;
    applyWidth();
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
