import { CopyLinearIcon as Copy } from '@solar-icons/js/linear/copy';
import { MaximizeLinearIcon as Maximize } from '@solar-icons/js/linear/maximize';
import { MinusLinearIcon as Minus } from '@solar-icons/js/linear/minus';
import { AddLinearIcon as Plus } from '@solar-icons/js/linear/add';
import { CloseLinearIcon as X } from '@solar-icons/js/linear/close';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const maxPixels = 16_000_000;

export function setupImages({ $, button, notify, fa }) {
  const dialog = $('imageViewer');
  const surface = $('imageSurface');
  const stage = $('imageStage');
  const enlarged = $('viewerImage');
  const status = $('imageStatus');
  let original;
  let scale = 1;
  let x = 0;
  let y = 0;
  let drag;

  const less = button('کوچک‌نمایی', () => zoomAt(scale / 1.25), Minus);
  const more = button('بزرگ‌نمایی', () => zoomAt(scale * 1.25), Plus);
  const reset = button('نمای کامل تصویر', () => zoomAt(1));
  const copy = button('کپی تصویر', () => copyImage(original), Copy);
  const fullscreen = button(
    'تمام‌صفحهٔ نمایشگر',
    async () => {
      try {
        if (document.fullscreenElement === surface) await document.exitFullscreen();
        else await surface.requestFullscreen();
      } catch {
        status.textContent = 'نمای تمام‌صفحه در دسترس نیست.';
      }
    },
    Maximize,
  );
  fullscreen.setAttribute('aria-pressed', 'false');
  if (!document.fullscreenEnabled) fullscreen.hidden = true;
  document.addEventListener('fullscreenchange', () => {
    fullscreen.setAttribute('aria-pressed', String(document.fullscreenElement === surface));
  });
  const close = button('بستن تصویر', () => dialog.close(), X);
  $('imageZoom').append(less, reset, more);
  $('imageActions').append(copy, fullscreen, close);

  function dimensions() {
    const fit = Math.min(
      Math.max(1, stage.clientWidth - 32) / original.naturalWidth,
      Math.max(1, stage.clientHeight - 32) / original.naturalHeight,
      1,
    );
    return { width: original.naturalWidth * fit, height: original.naturalHeight * fit };
  }

  function paint() {
    if (!dialog.open || !original) return;
    const { width, height } = dimensions();
    const limitX = Math.max(0, (width * scale - stage.clientWidth) / 2);
    const limitY = Math.max(0, (height * scale - stage.clientHeight) / 2);
    x = clamp(x, -limitX, limitX);
    y = clamp(y, -limitY, limitY);
    enlarged.style.width = width + 'px';
    enlarged.style.height = height + 'px';
    enlarged.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    stage.classList.toggle('pannable', limitX > 0 || limitY > 0);
    reset.textContent = fa(Math.round(scale * 100)) + '٪';
    less.disabled = scale <= 1;
    more.disabled = scale >= 6;
  }

  function zoomAt(next, pointer) {
    next = clamp(next, 1, 6);
    if (next === 1) {
      x = y = 0;
    } else {
      const bounds = stage.getBoundingClientRect();
      const px = pointer ? pointer.clientX - bounds.left - bounds.width / 2 : 0;
      const py = pointer ? pointer.clientY - bounds.top - bounds.height / 2 : 0;
      const ratio = next / scale;
      x = px + (x - px) * ratio;
      y = py + (y - py) * ratio;
    }
    scale = next;
    paint();
  }

  function open(image) {
    original = image;
    scale = 1;
    x = y = 0;
    status.textContent = '';
    enlarged.src = image.currentSrc;
    enlarged.alt = image.alt;
    $('imageViewerTitle').textContent = image.alt.trim() || 'نمایش تصویر';
    dialog.showModal();
    stage.focus();
    paint();
  }

  async function copyImage(image) {
    if (!image) return;
    try {
      const canvas = document.createElement('canvas');
      const ratio = Math.min(1, Math.sqrt(maxPixels / (image.naturalWidth * image.naturalHeight)));
      canvas.width = Math.max(1, Math.floor(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.floor(image.naturalHeight * ratio));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw Error();
      const result = await window.luma.copyImage(new Uint8Array(await blob.arrayBuffer()));
      if (!result || result.error) throw Error();
      const message = ratio < 1 ? 'تصویر با اندازهٔ کوچک‌تر کپی شد.' : 'تصویر کپی شد.';
      if (dialog.open) status.textContent = message;
      else notify(message);
    } catch {
      const message = 'کپی تصویر انجام نشد.';
      if (dialog.open) status.textContent = message;
      else notify(message);
    }
  }

  stage.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      zoomAt(scale * Math.exp(clamp(-event.deltaY * 0.003, -0.5, 0.5)), event);
    },
    { passive: false },
  );
  stage.ondblclick = (event) => zoomAt(scale > 1 ? 1 : 2.5, event);
  stage.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0 || !stage.classList.contains('pannable')) return;
    drag = { id: event.pointerId, startX: event.clientX - x, startY: event.clientY - y };
    stage.setPointerCapture(event.pointerId);
    stage.classList.add('dragging');
  };
  stage.onpointermove = (event) => {
    if (drag?.id !== event.pointerId) return;
    x = event.clientX - drag.startX;
    y = event.clientY - drag.startY;
    paint();
  };
  stage.onlostpointercapture = () => {
    drag = undefined;
    stage.classList.remove('dragging');
  };
  dialog.addEventListener('close', () => {
    if (document.fullscreenElement === surface) document.exitFullscreen().catch(() => {});
    original = undefined;
    drag = undefined;
    stage.classList.remove('dragging');
    enlarged.removeAttribute('src');
  });
  dialog.onkeydown = (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const pan = { ArrowLeft: [44, 0], ArrowRight: [-44, 0], ArrowUp: [0, 44], ArrowDown: [0, -44] };
    if (event.key === '+' || event.key === '=') zoomAt(scale * 1.25);
    else if (event.key === '-') zoomAt(scale / 1.25);
    else if (event.key === '0') zoomAt(1);
    else if (pan[event.key]) {
      const [dx, dy] = pan[event.key];
      x += dx;
      y += dy;
      paint();
    } else return;
    event.preventDefault();
  };
  new ResizeObserver(paint).observe(stage);

  return function decorate(page) {
    for (const image of page.querySelectorAll('article img[src]:not([hidden])')) {
      if (!image.naturalWidth) continue;
      const wrapper = document.createElement('span');
      wrapper.className = 'reader-image';
      const view = button(
        'نمایش تمام‌صفحهٔ تصویر',
        (event) => {
          event.stopPropagation();
          open(image);
        },
        null,
        'open-image',
      );
      image.draggable = false;
      if (image.alt.trim()) view.setAttribute('aria-label', 'نمایش تمام‌صفحهٔ تصویر · ' + image.alt);
      const controls = document.createElement('span');
      controls.className = 'reader-image-controls';
      controls.append(
        button(
          'کپی تصویر',
          (event) => {
            event.stopPropagation();
            copyImage(image);
          },
          Copy,
        ),
      );
      image.replaceWith(wrapper);
      view.replaceChildren(image);
      wrapper.append(view, controls);
    }
  };
}
