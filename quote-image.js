const width = 1080;
const padding = 128;
const lineHeight = 60;
const quoteFont = '400 38px Vazir, sans-serif';
const sourceFont = '500 23px Vazir, sans-serif';
const creditFont = '450 19px Vazir, sans-serif';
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
  const contentHeight = 108 + (lines.length - 1) * lineHeight + (title ? 208 : 172);
  const height = Math.max(380, contentHeight);
  if (width * height > 16_000_000)
    throw Error('متن انتخاب‌شده برای یک تصویر طولانی است. بخش کوتاه‌تری را انتخاب کنید.');
  canvas.width = width;
  canvas.height = height;
  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, '#fbf7ed');
  background.addColorStop(1, '#e9efe5');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  const quoteY = 108 + (height - contentHeight) / 2;
  const ornamentX = lines[0].dir === 'rtl' ? width - padding + 36 : padding - 36;
  const ornamentY = quoteY - 16;
  const ornamentLength = Math.min(114, (lines.length - 1) * lineHeight + 40);
  const ornament = ctx.createLinearGradient(0, ornamentY, 0, ornamentY + ornamentLength);
  ornament.addColorStop(0, '#7b9b8b');
  ornament.addColorStop(1, '#7b9b8b00');
  ctx.fillStyle = ornament;
  ctx.fillRect(ornamentX - 1, ornamentY, 2, ornamentLength);
  ctx.fillStyle = '#628b78';
  ctx.beginPath();
  ctx.moveTo(ornamentX, ornamentY - 5);
  ctx.lineTo(ornamentX + 5, ornamentY);
  ctx.lineTo(ornamentX, ornamentY + 5);
  ctx.lineTo(ornamentX - 5, ornamentY);
  ctx.closePath();
  ctx.fill();

  ctx.font = quoteFont;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#233b34';
  lines.forEach((line, i) => {
    ctx.direction = line.dir;
    ctx.textAlign = 'start';
    ctx.fillText(line.text, line.dir === 'rtl' ? width - padding : padding, quoteY + i * lineHeight);
  });

  const creditY = height - 62;
  const titleY = creditY - 36;
  const dividerY = (title ? titleY : creditY) - 42;
  ctx.fillStyle = '#9eb6a8';
  ctx.fillRect(width / 2 - 24, dividerY, 48, 1);
  ctx.textAlign = 'center';
  if (title) {
    ctx.font = sourceFont;
    ctx.direction = direction(title);
    ctx.fillStyle = '#4d655b';
    ctx.fillText(title, width / 2, titleY, width - padding * 2);
  }
  ctx.direction = 'rtl';
  ctx.font = creditFont;
  ctx.fillStyle = '#406657';
  ctx.fillText(credit, width / 2, creditY);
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
