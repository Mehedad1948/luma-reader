// Track offsets while folding Persian spelling and whitespace for precise highlights.
export function normalize(text, positions) {
  let key = '';
  for (let i = 0; i < text.length; i++) {
    let ch = text[i];
    if (/[\u064b-\u065fـ]/.test(ch)) continue;
    if (/[\s\u200c]/.test(ch)) {
      if (!key || key.endsWith(' ')) continue;
      ch = ' ';
    } else if (/[يى]/.test(ch)) ch = 'ی';
    else if (ch === 'ك') ch = 'ک';
    else if (/[أإآ]/.test(ch)) ch = 'ا';
    else if (/[۰-۹٠-٩]/.test(ch)) ch = String(ch.charCodeAt(0) & 15);
    else ch = ch.toLowerCase();
    positions?.push(i);
    key += ch;
  }
  return key.trimEnd();
}

export function passages(text) {
  const pieces = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + 680);
    if (end < text.length) {
      const boundary = Math.max(
        text.lastIndexOf('\n', end - 1),
        text.lastIndexOf('. ', end - 1),
        text.lastIndexOf('؟', end - 1),
      );
      const space = text.lastIndexOf(' ', end);
      if (boundary > start + 290) end = boundary + 1;
      else if (space > start + 300) end = space;
    }
    const passage = text.slice(start, end).trim();
    if (passage) pieces.push({ text: passage, offset: text.indexOf(passage, start) });
    start = end;
  }
  return pieces;
}

export function similarity(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}
