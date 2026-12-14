const width = 1080;
const padding = 104;
const lineHeight = 74;
const quoteFont = '520 48px Vazir, sans-serif';
const sourceFont = '550 26px Vazir, sans-serif';
const creditFont = '600 23px Vazir, sans-serif';
const credit = 'ساخته‌شده با لوما';
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function direction(text) {
  const firstLetter = text.match(/\p{Letter}/u)?.[0] || '';
  return /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(firstLetter) ? 'rtl' : 'ltr';
}

function wrap(context, text, limit) {
  const lines = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (context.measureText(next).width <= limit) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    if (context.measureText(word).width <= limit) {
      line = word;
      continue;
    }
    for (const { segment } of segmenter.segment(word)) {
      if (line && context.measureText(line + segment).width > limit) {
        lines.push(line);
        line = '';
      }
      line += segment;
    }
  }
  lines.push(line);
  return lines;
}

function drawCard(canvas, text, title) {
  const ctx = canvas.getContext('2d');
  ctx.font = quoteFont;
  const lines = text.split(/\r?\n/).flatMap((paragraph) => {
    const dir = direction(paragraph);
    ctx.direction = dir;
    return wrap(ctx, paragraph, width - padding * 2).map((line) => ({ text: line, dir }));
  });

  // Keep the entire selection. The clipboard and canvas have a shared bitmap limit.
  const height = Math.max(510, 318 + lines.length * lineHeight + (title ? 48 : 0));
  if (width * height > 16_000_000)
    throw Error('متن انتخاب‌شده برای یک تصویر طولانی است. بخش کوتاه‌تری را انتخاب کنید.');
  canvas.width = width;
  canvas.height = height;
  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, '#f8f3e7');
  background.addColorStop(1, '#e8ede1');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#c9d2c3';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(32, 32, width - 64, height - 64, 24);
  ctx.stroke();

  const rtl = direction(text) === 'rtl';
  const edge = rtl ? width - padding : padding;
  ctx.fillStyle = '#2c705f';
  ctx.fillRect(rtl ? edge - 52 : edge, 100, 52, 4);
  ctx.font = quoteFont;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#233b34';
  lines.forEach((line, i) => {
    ctx.direction = line.dir;
    ctx.textAlign = 'start';
    ctx.fillText(line.text, line.dir === 'rtl' ? width - padding : padding, 173 + i * lineHeight);
  });

  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  if (title) {
    ctx.font = sourceFont;
    ctx.direction = direction(title);
    ctx.fillStyle = '#4d655b';
    ctx.fillText(title, width / 2, height - 167, width - padding * 2);
  }
  ctx.fillStyle = '#abc1b4';
  ctx.fillRect(width / 2 - 35, height - 120, 70, 2);
  ctx.direction = 'rtl';
  ctx.font = creditFont;
  ctx.fillStyle = '#406657';
  ctx.fillText(credit, width / 2, height - 78);
}

export function setupQuoteImage({ $ }) {
  const dialog = $('quoteImageDialog');
  const canvas = $('quotePreview');
  const status = $('quoteImageStatus');
  const copy = $('copyQuoteImage');
  const save = $('saveQuoteImage');
  let blob;
  let revision = 0;

  async function open(text, title) {
    if (!text.trim() || dialog.open) return;
    const run = ++revision;
    blob = undefined;
    canvas.hidden = copy.disabled = save.disabled = true;
    status.textContent = 'در حال ساخت تصویر…';
    dialog.showModal();
    try {
      if (text.length > 30_000)
        throw Error('متن انتخاب‌شده برای یک تصویر طولانی است. بخش کوتاه‌تری را انتخاب کنید.');
      await Promise.all([
        document.fonts.load(quoteFont, text),
        document.fonts.load(sourceFont, title),
        document.fonts.load(creditFont, credit),
      ]);
      if (run !== revision || !dialog.open) return;
      drawCard(canvas, text.trim(), title);
      const result = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (run !== revision || !dialog.open) return;
      if (!result) throw Error('ساخت تصویر انجام نشد.');
      blob = result;
      canvas.setAttribute('aria-label', text);
      canvas.hidden = copy.disabled = save.disabled = false;
      status.textContent = '';
    } catch (error) {
      if (run === revision && dialog.open) status.textContent = error.message || 'ساخت تصویر انجام نشد.';
    }
  }

  copy.onclick = async () => {
    if (!blob) return;
    const run = revision;
    copy.disabled = true;
    try {
      const result = await window.luma.copyImage(new Uint8Array(await blob.arrayBuffer()));
      if (!result || result.error) throw Error();
      if (run === revision) status.textContent = 'تصویر کپی شد.';
    } catch {
      if (run === revision) status.textContent = 'کپی تصویر انجام نشد.';
    } finally {
      if (run === revision) copy.disabled = false;
    }
  };
  save.onclick = () => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = 'luma-quote.png';
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    revision++;
    blob = undefined;
    canvas.width = canvas.height = 1;
    canvas.removeAttribute('aria-label');
    $('viewport').focus({ preventScroll: true });
  });
  return open;
}
