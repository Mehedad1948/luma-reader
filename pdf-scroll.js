export function createPdfScroll({ source, view, page, onPagesChanged }) {
  const root = document.createElement('div');
  root.className = 'pdf-document';
  const slots = source.labels.map((label, index) => {
    const slot = document.createElement('div');
    slot.className = 'pdf-slot';
    slot.dataset.pdfPage = index;
    slot.setAttribute('role', 'group');
    slot.setAttribute('aria-label', label);
    root.append(slot);
    return slot;
  });
  const last = slots.length - 1;
  const ratios = new Map();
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
    root.style.setProperty('--pdf-viewport-height', view.clientHeight + 'px');
  }
  function schedule() {
    if (!frame && !disposed) frame = requestAnimationFrame(update);
  }
  function load(index, initial) {
    if (rendered.has(index)) return;
    if (pending.has(index)) return pending.get(index).promise;
    const task = new AbortController();
    const promise = (async () => {
      const slot = slots[index];
      let content;
      try {
        content = await (initial || source.section(index, width, { signal: task.signal }));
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
      if (height) {
        const ratio = height / width;
        ratios.set(index, ratio);
        slot.style.setProperty('--pdf-ratio', ratio);
        if (index === last) root.style.setProperty('--pdf-last-ratio', ratio);
      }
      slot.replaceChildren(content);
      rendered.set(index, content);
      // Replacing an estimated height can move the page the reader is viewing.
      if (index < anchor) view.scrollTop = scrollTop + top(anchor) - anchorTop;
      else if (index === anchor && height) seek(anchor, offset);
      onPagesChanged();
    })().finally(() => {
      if (pending.get(index)?.task === task) pending.delete(index);
      schedule();
    });
    pending.set(index, { task, promise });
    return promise;
  }
  function prune(first, end) {
    for (const [index, { task }] of pending) {
      if (index >= first && index <= end) continue;
      task.abort();
      pending.delete(index);
    }
    let changed = false;
    for (const index of rendered.keys()) {
      if (index >= first && index <= end) continue;
      slots[index].replaceChildren();
      rendered.delete(index);
      changed = true;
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
  async function go(index, offset, nextWidth, legacyOffset, initial) {
    if (width !== nextWidth) {
      prune(0, -1);
      width = nextWidth;
      root.style.setProperty('--pdf-width', width + 'px');
    }
    if (root.parentElement !== page) page.replaceChildren(root);
    resizeTail();
    seek(index, offset);
    const request = {};
    loading = request;
    prune(Math.max(0, index - 2), Math.min(last, pageAt(view.scrollTop + view.clientHeight) + 2));
    await load(index, initial);
    if (loading !== request || disposed) return;
    if (legacyOffset && pageAt(view.scrollTop) === index && ratios.has(index)) {
      // Older libraries stored progress through the single-page scroll range.
      const oldSpan = Math.max(0, width * ratios.get(index) + 75 - view.clientHeight);
      view.scrollTop = top(index) + offset * oldSpan;
    }
    loading = null;
    schedule();
  }
  return {
    go, top, span, fraction, seek, schedule, rendered,
    position: () => pageAt(view.scrollTop),
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      root.remove();
      prune(0, -1);
    },
  };
}
