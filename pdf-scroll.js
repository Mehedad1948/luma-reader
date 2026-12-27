export function createPdfScroll({ labels, language, loadPage, view, page, onPagesChanged }) {
  const root = document.createElement('div');
  root.className = 'pdf-document';
  const translated = language !== 'source';
  root.classList.toggle('pdf-translated-document', translated);
  const slots = labels.map((label, index) => {
    const slot = document.createElement('div');
    slot.className = 'pdf-slot';
    slot.dataset.pdfPage = index;
    slot.setAttribute('role', 'group');
    slot.setAttribute('aria-label', label);
    root.append(slot);
    return slot;
  });
  const last = slots.length - 1;
  const rendered = new Map();
  const pending = new Map();
  let width, frame, loading, disposed;

  function pageAt(top) {
    let low = 0;
    let high = last;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (slots[mid].offsetTop <= top + 1) low = mid;
      else high = mid - 1;
    }
    return low;
  }
  const top = (index) => slots[index].offsetTop;
  const span = (index) => Math.max(0, index === last
    ? view.scrollHeight - view.clientHeight - top(index)
    : top(index + 1) - top(index) - 2);
  const fraction = (index) => {
    const length = span(index);
    return length ? Math.max(0, Math.min(1, (view.scrollTop - top(index)) / length)) : 1;
  };
  function seek(index, offset) {
    view.scrollTop = top(index) + offset * span(index);
  }
  function resizeTail() {
    const height = Math.max(0, view.clientHeight - 75 - slots[last].offsetHeight);
    root.style.paddingBottom = height + 'px';
  }
  function schedule() {
    if (!frame && !disposed) frame = requestAnimationFrame(update);
  }
  function load(index, refresh = false) {
    if (rendered.has(index) && !refresh) return;
    if (pending.has(index)) return pending.get(index).promise;
    const task = new AbortController();
    const promise = (async () => {
      const slot = slots[index];
      let content;
      try {
        content = await loadPage(index, width, task.signal);
      } catch {
        if (task.signal.aborted) return;
        content = document.createElement('p');
        content.className = 'pdf-page-error';
        content.textContent = 'نمایش این صفحه ممکن نشد.';
      }
      if (task.signal.aborted) return;
      const scrollTop = view.scrollTop;
      const anchor = pageAt(scrollTop);
      const anchorTop = top(anchor);
      const offset = span(anchor) ? fraction(anchor) : 0;
      const height = parseFloat(content.style.height);
      if (height && !translated) {
        const ratio = height / width;
        slot.style.setProperty('--pdf-ratio', ratio);
      }
      slot.replaceChildren(content);
      rendered.set(index, content);
      if (index === last) resizeTail();
      // Replacing an estimated height can move the page the reader is viewing.
      if (index < anchor) view.scrollTop = scrollTop + top(anchor) - anchorTop;
      else if (index === anchor && (height || translated)) seek(anchor, offset);
      onPagesChanged(index);
    })().finally(() => {
      if (pending.get(index)?.task === task) pending.delete(index);
      schedule();
    });
    pending.set(index, { task, promise });
    return promise;
  }
  function unload(index) {
    pending.get(index)?.task.abort();
    pending.delete(index);
    if (!rendered.delete(index)) return false;
    const slot = slots[index];
    if (translated) slot.style.setProperty('--pdf-height', slot.offsetHeight + 'px');
    slot.replaceChildren();
    return true;
  }
  function prune(first, end) {
    let changed = false;
    for (const index of new Set([...pending.keys(), ...rendered.keys()])) {
      if (index >= first && index <= end) continue;
      if (unload(index)) changed = true;
    }
    if (changed) onPagesChanged();
  }
  function update() {
    frame = 0;
    if (disposed || loading) return;
    resizeTail();
    const first = pageAt(view.scrollTop);
    const end = pageAt(view.scrollTop + view.clientHeight);
    const startBuffer = Math.max(0, first - 2);
    const endBuffer = Math.min(last, end + 2);
    prune(startBuffer, endBuffer);
    if (pending.size) return;
    for (let i = first; i <= endBuffer; i++) {
      if (!rendered.has(i)) return void load(i);
    }
    for (let i = first - 1; i >= startBuffer; i--) {
      if (!rendered.has(i)) return void load(i);
    }
  }
  async function go(index, offset, nextWidth, legacyOffset) {
    if (width !== nextWidth) {
      prune(0, -1);
      width = nextWidth;
      root.style.setProperty('--pdf-width', width + 'px');
      if (translated) for (const slot of slots) slot.style.removeProperty('--pdf-height');
    }
    if (root.parentElement !== page) page.replaceChildren(root);
    resizeTail();
    seek(index, offset);
    const request = {};
    loading = request;
    prune(Math.max(0, index - 2), Math.min(last, pageAt(view.scrollTop + view.clientHeight) + 2));
    await load(index, translated);
    if (loading !== request || disposed) return;
    if (legacyOffset && pageAt(view.scrollTop) === index) {
      // Older libraries stored progress through the single-page scroll range.
      const oldSpan = Math.max(0, slots[index].offsetHeight + 75 - view.clientHeight);
      view.scrollTop = top(index) + offset * oldSpan;
    }
    loading = null;
    schedule();
  }
  return {
    go, top, span, fraction, seek, schedule, rendered, language,
    reflow(index, offset) {
      resizeTail();
      seek(index, offset);
      schedule();
    },
    invalidate(index) {
      if (unload(index)) onPagesChanged(index);
      schedule();
    },
    position: () => pageAt(view.scrollTop),
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      root.remove();
      prune(0, -1);
    },
  };
}
