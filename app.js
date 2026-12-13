import { openDB } from 'idb';
import {
  createIcons,
  createElement,
  Library,
  BookOpen,
  Heart,
  CircleCheck,
  Book,
  FileText,
  Sparkles,
  Moon,
  Search,
  Plus,
  LayoutGrid,
  List,
  ArrowRight,
  Bookmark,
  Volume2,
  Minus,
  ChevronLeft,
  ChevronRight,
  X,
  Settings,
  Copy,
  Download,
  Ellipsis,
  Trash2,
  Highlighter,
} from 'lucide';
import { openDocument } from './books.js';
import { artwork } from './art.js';
import { setupAI } from './assistant.js';

const $ = (id) => document.getElementById(id);
const fa = (n) => n.toLocaleString('fa');
const icons = {
  Library,
  BookOpen,
  Heart,
  CircleCheck,
  Book,
  FileText,
  Sparkles,
  Moon,
  Search,
  Plus,
  LayoutGrid,
  List,
  ArrowRight,
  Bookmark,
  Volume2,
  Minus,
  ChevronLeft,
  ChevronRight,
  X,
  Settings,
  Copy,
  Download,
  Highlighter,
};
createIcons({ icons, nameAttr: 'data-icon' });
function node(tag, cls = '', text = '') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}
function button(label, action, icon, cls = '') {
  const el = node('button', cls, icon ? '' : label);
  el.title = label;
  el.setAttribute('aria-label', label);
  if (icon) el.append(createElement(icon));
  el.onclick = action;
  return el;
}
let toastTimer;
function notify(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').showPopover();
  toastTimer = setTimeout(() => $('toast').hidePopover(), 4000);
}
function panel(title, ...children) {
  $('panel').querySelector('h2').textContent = title;
  $('inside').replaceChildren(...children);
  if (!$('panel').open) $('panel').showModal();
}
document.querySelectorAll('.close').forEach((el) => (el.onclick = () => el.closest('dialog').close()));
const db = await openDB('luma', 1, {
  upgrade(db) {
    for (const name of ['files', 'books', 'settings', 'drafts']) db.createObjectStore(name);
  },
});
const books = await db.getAll('books');
let collection = 'all',
  active,
  source,
  rendering = false,
  importing = false;
let list = localStorage.view === 'list';
let zoom = Number(localStorage.zoom) || 1;
let size = Number(localStorage.size) || 21;
let renderId = 0;
const searchKey = (str) =>
  str
    .toLowerCase()
    .replace(/[\u064b-\u065fـ]/g, '')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) & 15))
    .replace(/[\u200c\s]+/g, ' ')
    .trim();
function save(book) {
  return db.put('books', book, book.id).catch(() => notify('ذخیرهٔ تغییرات ممکن نشد.'));
}
setupAI($, db, notify, () => ({ active, source }));
document.documentElement.classList.toggle('dark', localStorage.theme === 'dark');
document.querySelectorAll('.theme').forEach(
  (el) =>
    (el.onclick = () => {
      localStorage.theme = document.documentElement.classList.toggle('dark') ? 'dark' : 'light';
    }),
);
if (navigator.platform.startsWith('Mac')) document.querySelector('kbd').textContent = '⌘ K';
$('hero').style.backgroundImage = 'url(' + artwork(0, '', true) + ')';

async function addBook(file, sample) {
  const format = file.name.split('.').pop().toUpperCase();
  if (!['EPUB', 'PDF'].includes(format)) throw Error('فقط فایل EPUB یا PDF انتخاب کنید.');
  if (file.size > 300 * 1024 * 1024) throw Error('حداکثر حجم هر فایل ۳۰۰ مگابایت است.');
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const id = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
  if (books.some((b) => b.id === id)) return false;
  const doc = await openDocument(file, format);
  try {
    const title = doc.title?.trim() || file.name.replace(/\.[^.]+$/, '');
    let cover = doc.cover;
    if (sample !== undefined) cover = artwork(sample, title);
    else if (doc.thumbnail) cover = await doc.thumbnail().catch(() => null);
    if (!cover) cover = artwork(books.length % 4, title);
    const book = {
      id,
      format,
      title,
      author: doc.author || '',
      cover,
      count: doc.labels.length,
      added: sample === undefined ? Date.now() : 10 - sample,
      opened: 0,
      position: 0,
      offset: 0,
      star: false,
      finished: false,
      marks: [],
    };
    const tx = db.transaction(['books', 'files'], 'readwrite');
    await Promise.all([
      tx.objectStore('books').add(book, id),
      tx.objectStore('files').add(file, id),
      tx.done,
    ]);
    books.push(book);
    return true;
  } finally {
    await doc.dispose();
  }
}

async function importFiles(files) {
  if (importing || !files.length) return;
  importing = true;
  $('add').disabled = true;
  const failed = [];
  let added = 0,
    duplicates = 0;
  try {
    for (const file of files) {
      notify('در حال افزودن ' + file.name);
      try {
        if (await addBook(file)) added++;
        else duplicates++;
      } catch (error) {
        failed.push(
          node(
            'p',
            '',
            file.name +
              ' — ' +
              (/[\u0600-\u06ff]/.test(error.message)
                ? error.message
                : 'فایل خوانده نشد یا فضای کافی وجود ندارد.'),
          ),
        );
      }
    }
    reset();
    $('sort').value = 'added';
    draw();
    $('scroll').scrollTop = 0;
    notify(
      [added && fa(added) + ' کتاب اضافه شد', duplicates && fa(duplicates) + ' فایل تکراری']
        .filter(Boolean)
        .join(' · ') || 'افزودن انجام نشد',
    );
    if (failed.length) panel('فایل‌های واردنشده', ...failed);
  } finally {
    importing = false;
    $('add').disabled = false;
  }
}
$('add').onclick = () => $('files').click();
$('files').onchange = () => {
  importFiles([...$('files').files]);
  $('files').value = '';
};
document.ondragover = (e) => {
  e.preventDefault();
  $('drop').hidden = !!active || !!document.querySelector('dialog[open]');
};
document.ondragleave = (e) => {
  if (!e.relatedTarget) $('drop').hidden = true;
};
document.ondrop = (e) => {
  e.preventDefault();
  $('drop').hidden = true;
  if (!active && !document.querySelector('dialog[open]')) importFiles([...e.dataTransfer.files]);
};

function setCollection(value) {
  collection = value;
  for (const el of $('categories').querySelectorAll('button'))
    el.classList.toggle('selected', el.dataset.filter === value);
}
function reset() {
  $('query').value = '';
  setCollection('all');
  draw();
}
$('categories').onclick = (e) => {
  const filter = e.target.closest('button')?.dataset.filter;
  if (filter) {
    setCollection(filter);
    draw();
    $('scroll').scrollTop = 0;
  }
};
$('list').onclick = $('grid').onclick = (e) => {
  localStorage.view = e.currentTarget.id;
  list = localStorage.view === 'list';
  draw();
};
$('query').oninput = $('sort').onchange = draw;

function options(book) {
  const finish = button(book.finished ? 'بازگشت به مطالعه' : 'علامت‌گذاری به‌عنوان تمام‌شده', () => {
    book.finished = !book.finished;
    save(book);
    draw();
    $('panel').close();
  });
  const remove = button(
    'حذف از کتابخانه',
    () => {
      panel(
        'حذف «' + book.title + '»؟',
        node(
          'p',
          'hint',
          'نسخهٔ داخل کتابخانه، نشانک‌ها و پیش‌نویس‌ها حذف می‌شوند. فایل اصلی در جای خود می‌ماند.',
        ),
        button('انصراف', () => $('panel').close()),
        button(
          'حذف کتاب',
          async () => {
            const tx = db.transaction(['books', 'files', 'drafts'], 'readwrite');
            for (const store of ['books', 'files']) tx.objectStore(store).delete(book.id);
            tx.objectStore('drafts').delete(IDBKeyRange.bound(book.id + ':', book.id + ':\uffff'));
            await tx.done;
            books.splice(books.indexOf(book), 1);
            draw();
            $('panel').close();
          },
          null,
          'danger',
        ),
      );
    },
    null,
    'danger',
  );
  remove.prepend(createElement(Trash2));
  panel(
    book.title,
    node('span', 'hint', book.format + ' · ' + fa(book.count) + (book.format === 'PDF' ? ' صفحه' : ' بخش')),
    finish,
    remove,
  );
}

function card(book) {
  const container = node('div', 'card');
  const open = button(book.title, () => read(book), null, 'book');
  const cover = node('span', 'cover');
  const img = node('img');
  img.alt = '';
  img.src = book.cover;
  img.loading = 'lazy';
  img.draggable = false;
  cover.append(img, node('span', 'format', book.format));
  const meta = node('span', 'meta');
  const title = node('strong', '', book.title);
  title.dir = 'auto';
  const by = node('small', '', book.author || book.format);
  by.dir = 'auto';
  meta.append(title, by);
  const track = node('span', 'track');
  track.hidden = !book.opened && !book.finished;
  const bar = node('i');
  const progress = book.finished
    ? 100
    : Math.max(1, Math.floor(((book.position + book.offset) * 100) / book.count));
  bar.style.width = progress + '%';
  track.title = fa(progress) + '٪';
  track.append(bar);
  open.replaceChildren(cover, meta, track);
  const heart = button(
    book.star ? 'حذف از علاقه‌مندی‌ها' : 'افزودن به علاقه‌مندی‌ها',
    () => {
      book.star = !book.star;
      save(book);
      draw();
    },
    Heart,
    'heart' + (book.star ? ' on' : ''),
  );
  container.append(
    open,
    heart,
    button('گزینه‌های کتاب', () => options(book), Ellipsis, 'more'),
  );
  return container;
}
function draw() {
  const query = searchKey($('query').value);
  const filters = {
    all: () => true,
    reading: (b) => b.opened && !b.finished,
    star: (b) => b.star,
    finished: (b) => b.finished,
  };
  const match = filters[collection] || ((b) => b.format === collection);
  const compare = {
    added: (a, b) => b.added - a.added,
    title: (a, b) => a.title.localeCompare(b.title, 'fa'),
    recent: (a, b) => b.opened - a.opened || b.added - a.added,
  };
  const subset = books
    .filter((b) => match(b) && searchKey(b.title + ' ' + b.author).includes(query))
    .sort(compare[$('sort').value]);
  const featured = books.filter((b) => !b.finished).sort(compare.recent)[0];
  const hero = $('hero');
  hero.hidden = !!query || collection !== 'all' || !featured;
  if (!hero.hidden) {
    hero.querySelector('span').textContent = featured.opened ? 'ادامهٔ مطالعه' : 'برای شروع';
    hero.querySelector('h1').textContent = featured.title;
    hero.querySelector('p').textContent =
      [featured.author, featured.format === 'PDF' ? 'صفحهٔ' : 'بخش'].filter(Boolean).join('   ·   ') +
      ' ' +
      fa(featured.position + 1) +
      ' از ' +
      fa(featured.count);
    $('resume').replaceChildren(featured.opened ? 'ادامه دادن' : 'شروع مطالعه', createElement(ChevronLeft));
    $('resume').onclick = () => read(featured);
  }
  $('heading').textContent = query
    ? 'نتایج جست‌وجو'
    : collection === 'all'
      ? 'کتابخانهٔ من'
      : $('categories').querySelector('.selected').textContent;
  $('count').textContent = fa(subset.length) + ' کتاب';
  $('shelf').classList.toggle('rows', list);
  $('grid').classList.toggle('selected', !list);
  $('list').classList.toggle('selected', list);
  $('shelf').replaceChildren(...subset.map(card));
  $('empty').hidden = !!subset.length;
  $('empty').querySelector('h3').textContent = query
    ? 'کتابی پیدا نشد'
    : books.length
      ? 'هنوز کتابی در این بخش نیست'
      : 'یک فایل PDF یا EPUB اینجا رها کنید';
  const action = $('empty').querySelector('button');
  action.textContent = books.length ? 'نمایش همهٔ کتاب‌ها' : 'انتخاب فایل';
  action.onclick = books.length ? reset : () => $('files').click();
}

const view = $('viewport');
let positionTimer;
function storePosition() {
  clearTimeout(positionTimer);
  if (!active || rendering) return;
  active.offset = view.scrollTop / Math.max(1, view.scrollHeight - view.clientHeight);
  save(active);
}
view.onscroll = () => {
  clearTimeout(positionTimer);
  positionTimer = setTimeout(storePosition, 220);
};
window.addEventListener('pagehide', storePosition);
async function read(book) {
  if (active) return;
  active = book;
  try {
    source = await openDocument(await db.get('files', book.id), book.format);
    book.opened = Date.now();
    $('booktitle').textContent = book.title;
    $('seek').max = book.count;
    $('library').hidden = true;
    $('reader').hidden = false;
    await render(book.position, book.offset);
  } catch {
    active = null;
    notify('باز کردن کتاب ممکن نشد.');
  }
}
function stopSpeech() {
  speechSynthesis.cancel();
  $('speak').classList.remove('on');
}
async function render(index, offset = 0, fragment = '') {
  if (!source || index < 0 || index >= active.count) return;
  const id = ++renderId;
  rendering = true;
  stopSpeech();
  CSS.highlights.clear();
  $('page').textContent = '…';
  active.position = index;
  active.offset = offset;
  $('seek').value = index + 1;
  $('where').textContent =
    (active.format === 'PDF' ? 'صفحهٔ ' : 'بخش ') + fa(index + 1) + ' از ' + fa(active.count);
  $('prev').disabled = index === 0;
  $('next').disabled = index === active.count - 1 && active.finished;
  $('next').firstChild.textContent = index === active.count - 1 ? 'پایان' : 'بعدی';
  $('mark').classList.toggle('on', active.marks.includes(index));
  $('page').style.setProperty('--size', size + 'px');
  try {
    const width = Math.round(Math.min(800, view.clientWidth - 48) * zoom);
    const page = await source.section(index, width);
    if (id !== renderId) return;
    $('page').replaceChildren(page);
    await Promise.allSettled([
      document.fonts.ready,
      ...Array.from(page.querySelectorAll('img'), (img) => img.decode()),
    ]);
    if (id !== renderId) return;
    paintNotes();
    view.scrollTop = offset * (view.scrollHeight - view.clientHeight);
    view.scrollLeft = (view.scrollWidth - view.clientWidth) / 2;
    if (fragment)
      [...page.querySelectorAll('[data-anchor]')]
        .find((el) => el.dataset.anchor === fragment)
        ?.scrollIntoView();
    view.focus({ preventScroll: true });
  } catch {
    if (id === renderId) $('page').textContent = 'نمایش این بخش ممکن نشد.';
  } finally {
    if (id === renderId) {
      rendering = false;
      storePosition();
    }
  }
}
$('back').onclick = () => {
  storePosition();
  ++renderId;
  stopSpeech();
  source.dispose();
  source = active = null;
  $('page').replaceChildren();
  $('reader').hidden = true;
  $('library').hidden = false;
  draw();
};
$('page').onclick = (e) => {
  const link = e.target.closest('[data-target]');
  if (link) render(Number(link.dataset.target), 0, link.dataset.fragment);
};
$('page').onkeydown = (e) => {
  if (e.key === 'Enter' && e.target.dataset.target) e.target.click();
};
$('prev').onclick = () => render(active.position - 1);
$('next').onclick = () => {
  if (active.position + 1 < active.count) return render(active.position + 1);
  active.finished = true;
  save(active);
  $('back').click();
};
$('seek').onchange = () => render(Number($('seek').value) - 1);
$('mark').onclick = () => {
  const i = active.position;
  if (active.marks.includes(i)) active.marks = active.marks.filter((n) => n !== i);
  else active.marks.push(i);
  $('mark').classList.toggle('on', active.marks.includes(i));
  save(active);
};
$('toc').onclick = () => {
  const list = source.labels.map((label, i) => {
    const el = button(
      label,
      () => {
        $('panel').close();
        render(i);
      },
      null,
      i === active.position ? 'selected' : '',
    );
    el.dir = 'auto';
    if (active.marks.includes(i)) el.prepend(createElement(Bookmark));
    return el;
  });
  const marked = list.filter((_, i) => active.marks.includes(i));
  const all = button('همهٔ بخش‌ها', () => panel(active.title, bookmarks, ...list));
  const bookmarks = button(
    'نشانک‌ها (' + fa(marked.length) + ')',
    () => panel('نشانک‌ها', all, ...marked),
    null,
    'tint',
  );
  panel(active.title, bookmarks, ...list);
};
$('smaller').onclick = $('larger').onclick = (e) => {
  storePosition();
  const step = e.currentTarget.id === 'larger' ? 1 : -1;
  if (active.format === 'PDF') localStorage.zoom = zoom = Math.max(0.5, Math.min(3, zoom + step * 0.15));
  else localStorage.size = size = Math.max(14, Math.min(40, size + step * 2));
  render(active.position, active.offset);
};
let resizing;
window.onresize = () => {
  clearTimeout(resizing);
  resizing = setTimeout(() => {
    if (active?.format === 'PDF' && source) render(active.position, active.offset);
  }, 200);
};
$('speak').onclick = async () => {
  if ($('speak').classList.contains('on')) return stopSpeech();
  const id = renderId;
  const text = await source.text(active.position);
  if (id !== renderId) return;
  if (!text) return notify('متنی برای خواندن پیدا نشد.');
  const lang = /[\u0600-\u06ff]/.test(text) ? 'fa' : 'en';
  const voice = speechSynthesis.getVoices().find((v) => v.localService && v.lang.startsWith(lang));
  if (!voice) return notify('صدای محلی این زبان روی دستگاه موجود نیست.');
  const chunks = text.match(/.{1,190}(?:\s|$)|.{1,190}/g) || [];
  $('speak').classList.add('on');
  function play() {
    if (id !== renderId || !$('speak').classList.contains('on')) return;
    if (!chunks.length) return stopSpeech();
    const line = new SpeechSynthesisUtterance(chunks.shift());
    line.voice = voice;
    line.lang = voice.lang;
    line.onend = play;
    line.onerror = stopSpeech;
    speechSynthesis.speak(line);
  }
  play();
};

function textRange(start, end) {
  const walker = document.createTreeWalker($('page'), NodeFilter.SHOW_TEXT);
  const range = new Range();
  let at = 0;
  while (walker.nextNode()) {
    const n = walker.currentNode;
    const next = at + n.length;
    if (at <= start && start < next) range.setStart(n, start - at);
    if (at < end && end <= next) {
      range.setEnd(n, end - at);
      return range;
    }
    at = next;
  }
}
function paintNotes() {
  const ranges = (active.notes || [])
    .filter((n) => n.part === active.position)
    .map((n) => textRange(n.start, n.end))
    .filter(Boolean);
  CSS.highlights.set('notes', new Highlight(...ranges));
}
$('highlight').onmousedown = (e) => e.preventDefault();
$('highlight').onclick = () => {
  const selection = window.getSelection();
  const notes = (active.notes ??= []);
  if (
    selection.rangeCount &&
    selection.toString().trim() &&
    $('page').contains(selection.getRangeAt(0).commonAncestorContainer)
  ) {
    const selected = selection.getRangeAt(0);
    const before = document.createRange();
    before.selectNodeContents($('page'));
    before.setEnd(selected.startContainer, selected.startOffset);
    const start = before.toString().length;
    const text = selected.toString();
    const end = start + text.length;
    if (!notes.some((n) => n.part === active.position && n.start === start && n.end === end)) {
      notes.push({ start, end, text, part: active.position });
      save(active);
    }
    selection.removeAllRanges();
    paintNotes();
    return;
  }
  const hint = node('p', 'hint', 'برای افزودن هایلایت، متن را انتخاب کنید و دکمهٔ ماژیک را بزنید.');
  const rows = notes.map((note) => {
    const row = node('div', 'row');
    const go = button(
      source.labels[note.part],
      async () => {
        $('panel').close();
        await render(note.part);
        const range = textRange(note.start, note.end);
        if (range)
          view.scrollTop += range.getBoundingClientRect().top - view.getBoundingClientRect().top - 80;
      },
      null,
      'result',
    );
    const excerpt = node('small', '', note.text.slice(0, 170));
    excerpt.dir = 'auto';
    go.append(excerpt);
    row.append(
      go,
      button(
        'حذف هایلایت',
        () => {
          active.notes = active.notes.filter((n) => n !== note);
          row.remove();
          save(active);
          paintNotes();
        },
        Trash2,
        'danger',
      ),
    );
    return row;
  });
  panel('هایلایت‌ها', hint, ...rows);
};
$('searchBook').onclick = () => {
  const input = node('input');
  input.type = 'search';
  input.dir = 'auto';
  input.placeholder = 'جست‌وجو در متن کتاب';
  const results = node('div');
  panel('جست‌وجو', input, results);
  input.focus();
  let timer,
    version = 0;
  input.oninput = () => {
    clearTimeout(timer);
    const q = searchKey(input.value);
    const request = ++version;
    results.replaceChildren();
    if (!q) return;
    timer = setTimeout(async () => {
      const status = node('p', 'hint', 'در حال جست‌وجو…');
      results.append(status);
      let count = 0;
      const countAtStart = active.count;
      for (let i = 0; i < countAtStart; i++) {
        if (request !== version || !$('panel').open) return;
        const text = (await source.text(i).catch(() => '')).replace(/\s+/g, ' ');
        if (request !== version || !$('panel').open) return;
        const pos = searchKey(text).indexOf(q);
        if (pos < 0) continue;
        count++;
        const result = button(
          source.labels[i],
          async () => {
            $('panel').close();
            await render(i);
            const walker = document.createTreeWalker($('page'), NodeFilter.SHOW_TEXT);
            const ranges = [];
            while (walker.nextNode()) {
              const n = walker.currentNode;
              const start = n.data.toLowerCase().indexOf(input.value.trim().toLowerCase());
              if (start < 0) continue;
              const range = new Range();
              range.setStart(n, start);
              range.setEnd(n, start + input.value.trim().length);
              ranges.push(range);
            }
            if (ranges.length) {
              CSS.highlights.set('found', new Highlight(...ranges));
              view.scrollTop +=
                ranges[0].getBoundingClientRect().top - view.getBoundingClientRect().top - 100;
            }
          },
          null,
          'result',
        );
        const preview = node('small', '', text.slice(Math.max(0, pos - 35), pos + 100));
        preview.dir = 'auto';
        result.append(preview);
        results.append(result);
      }
      status.textContent = fa(count) + ' نتیجه';
    }, 260);
  };
  $('panel').addEventListener(
    'close',
    () => {
      version++;
      clearTimeout(timer);
    },
    { once: true },
  );
};
document.onkeydown = (e) => {
  if (document.querySelector('dialog[open]')) return;
  if (e.ctrlKey || e.metaKey) {
    if (['KeyK', 'KeyF'].includes(e.code)) {
      e.preventDefault();
      if (active) $('searchBook').click();
      else $('query').focus();
    }
    if (!active && e.code === 'KeyO') {
      e.preventDefault();
      $('add').click();
    }
    return;
  }
  if (!active || !source || e.target.matches('input')) return;
  if (e.key === 'Escape') $('back').click();
  if (e.key === 'ArrowLeft' && active.position + 1 < active.count) $('next').click();
  if (e.key === 'ArrowRight') $('prev').click();
};

speechSynthesis.getVoices();
if (!(await db.get('settings', 'initialized'))) {
  $('add').disabled = true;
  await document.fonts.load('750 54px Vazir', 'کتاب');
  try {
    for (let i = 0; i < 4; i++) {
      const file = i + (i === 3 ? '.pdf' : '.epub');
      const response = await fetch(file);
      if (!response.ok) throw Error();
      await addBook(new File([await response.blob()], file), i);
    }
    await db.put('settings', true, 'initialized');
  } catch (error) {
    notify('بارگذاری نمونه‌ها کامل نشد.');
    console.error(error);
  }
  $('add').disabled = false;
}
draw();
