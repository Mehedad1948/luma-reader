import { setupQuoteImage } from './quote-image.js';
import { setupImages } from './image-viewer.js';
import { pageSource, translation } from './translation-source.js';
import samples from './sample-books.json';
import { setupHighlights } from './highlights.js';
import { setupReading } from './reading.js';
import { setupBilingual } from './bilingual.js';
import { setupResearch } from './research.js';
import { createElement } from './icons.js';
import { openDB } from 'idb';
import { createIcons } from '@solar-icons/js';
import { EyeLinearIcon as Eye } from '@solar-icons/js/linear/eye';
import { EyeOffLinearIcon as EyeOff } from '@solar-icons/js/linear/eye-off';
import { ExportLinearIcon as ExternalLink } from '@solar-icons/js/linear/export';
import { RefreshLinearIcon as RefreshCw } from '@solar-icons/js/linear/refresh';
import { ScannerLinearIcon as ScanText } from '@solar-icons/js/linear/scanner';
import { Tuning3OutlineIcon as SlidersHorizontal } from '@solar-icons/js/outline/tuning-3';
import { MaximizeLinearIcon as Maximize } from '@solar-icons/js/linear/maximize';
import { MinimizeLinearIcon as Minimize } from '@solar-icons/js/linear/minimize';
import { PlugLinearIcon as Cable } from '@solar-icons/js/linear/plug';
import { PenLinearIcon as Pencil } from '@solar-icons/js/linear/pen';
import { TranslateOutlineIcon as Languages } from '@solar-icons/js/outline/translate';
import { LibraryLinearIcon as Library } from '@solar-icons/js/linear/library';
import { Book2LinearIcon as BookOpen } from '@solar-icons/js/linear/book-2';
import { HeartLinearIcon as Heart } from '@solar-icons/js/linear/heart';
import { CheckCircleLinearIcon as CircleCheck } from '@solar-icons/js/linear/check-circle';
import { DangerTriangleLinearIcon as DangerTriangle } from '@solar-icons/js/linear/danger-triangle';
import { FileTextLinearIcon as FileText } from '@solar-icons/js/linear/file-text';
import { StarsLinearIcon as Sparkles } from '@solar-icons/js/linear/stars';
import { MoonLinearIcon as Moon } from '@solar-icons/js/linear/moon';
import { MagnifierLinearIcon as Search } from '@solar-icons/js/linear/magnifier';
import { AddLinearIcon as Plus } from '@solar-icons/js/linear/add';
import { WidgetLinearIcon as LayoutGrid } from '@solar-icons/js/linear/widget';
import { ListLinearIcon as List } from '@solar-icons/js/linear/list';
import { ArrowRightLinearIcon as ArrowRight } from '@solar-icons/js/linear/arrow-right';
import { MinusLinearIcon as Minus } from '@solar-icons/js/linear/minus';
import { AltArrowLeftLinearIcon as ChevronLeft } from '@solar-icons/js/linear/alt-arrow-left';
import { AltArrowRightLinearIcon as ChevronRight } from '@solar-icons/js/linear/alt-arrow-right';
import { AltArrowDownLinearIcon as ChevronDown } from '@solar-icons/js/linear/alt-arrow-down';
import { CloseLinearIcon as X } from '@solar-icons/js/linear/close';
import { SettingsLinearIcon as Settings } from '@solar-icons/js/linear/settings';
import { CopyLinearIcon as Copy } from '@solar-icons/js/linear/copy';
import { DownloadLinearIcon as Download } from '@solar-icons/js/linear/download';
import { MenuDotsLinearIcon as Ellipsis } from '@solar-icons/js/linear/menu-dots';
import { TrashBinTrashLinearIcon as Trash2 } from '@solar-icons/js/linear/trash-bin-trash';
import { HighlighterLinearIcon as Highlighter } from '@solar-icons/js/linear/highlighter';
import { NotebookLinearIcon as Notebook } from '@solar-icons/js/linear/notebook';
import { openDocument } from './books.js';
import { createPdfScroll } from './pdf-scroll.js';
import { artwork } from './art.js';
import { setupSearch } from './search.js';
import { setupAI, markdown } from './assistant.js';

const $ = (id) => document.getElementById(id);
const fa = (n) => n.toLocaleString('fa');
const icons = {
  EyeIcon: Eye,
  EyeOffIcon: EyeOff,
  ExternalLinkIcon: ExternalLink,
  RefreshCwIcon: RefreshCw,
  ScanTextIcon: ScanText,
  SlidersHorizontalIcon: SlidersHorizontal,
  MaximizeIcon: Maximize,
  MinimizeIcon: Minimize,
  CableIcon: Cable,
  PencilIcon: Pencil,
  LanguagesIcon: Languages,
  LibraryIcon: Library,
  BookOpenIcon: BookOpen,
  HeartIcon: Heart,
  CircleCheckIcon: CircleCheck,
  DangerTriangleIcon: DangerTriangle,
  FileTextIcon: FileText,
  SparklesIcon: Sparkles,
  MoonIcon: Moon,
  SearchIcon: Search,
  PlusIcon: Plus,
  LayoutGridIcon: LayoutGrid,
  ListIcon: List,
  ArrowRightIcon: ArrowRight,
  MinusIcon: Minus,
  ChevronLeftIcon: ChevronLeft,
  ChevronRightIcon: ChevronRight,
  ChevronDownIcon: ChevronDown,
  XIcon: X,
  SettingsIcon: Settings,
  CopyIcon: Copy,
  DownloadIcon: Download,
  EllipsisIcon: Ellipsis,
  Trash2Icon: Trash2,
  HighlighterIcon: Highlighter,
  NotebookIcon: Notebook,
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
const decorateImages = setupImages({ $, button, notify, fa });
function panel(title, ...children) {
  $('panel').querySelector('h2').textContent = title;
  $('inside').replaceChildren(...children);
  if (!$('panel').open) $('panel').showModal();
}
document.querySelectorAll('.close').forEach((el) => (el.onclick = () => el.closest('dialog').close()));
document.querySelectorAll('dialog').forEach((dialog) => {
  const outside = (event) => {
    const rect = dialog.getBoundingClientRect();
    return event.target === dialog &&
      (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom);
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (event) => (pressedOutside = outside(event)));
  dialog.addEventListener('click', (event) => {
    if (pressedOutside && outside(event)) dialog.requestClose();
    pressedOutside = false;
  });
});
const db = await openDB('luma', 2, {
  upgrade(db) {
    for (const name of ['files', 'books', 'settings', 'drafts', 'vectors'])
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
  },
});
const books = await db.getAll('books');
let collection = 'all',
  formatFilter = 'all',
  active,
  source,
  rendering = false,
  importing = false;
const savedCollections = new Set(['highlights', 'notes', 'summaries']);
let summaryBooks = null;
let summaryCollectionRequest = 0;
let list = localStorage.view === 'list';
let zoom = Number(localStorage.zoom) || 1;
let size = Number(localStorage.size) || 21;
let renderId = 0;
let summaryEntry = null;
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
const bilingual = setupBilingual({
  $, node, current: () => ({ source, active, summary: summaryEntry }), render, notify, fa,
  refreshPdfPart: (part) => pdfScroll?.invalidate(part),
});
const assistant = setupAI(
  $,
  db,
  notify,
  () => ({ active, source, summary: summaryEntry }),
  () => setPane('summaries'),
  (id) => {
    research.sync(id, 'summaries');
    const entry = summaryEntry;
    if (entry && active?.id === id) {
      db.get('drafts', entry.id).then((record) => {
        if (summaryEntry === entry && record) {
          summaryEntry = { ...entry, record };
          drawReaderSummary();
        }
      }).catch(() => {});
    }
  },
  bilingual.switchTo,
  showReaderSummary,
);
const readingTheme = $('readingTheme');
const themeChoices = new Map(
  Array.from(readingTheme.querySelectorAll('input'), (input) => [input.value, input]),
);
const darkThemes = new Set(['dark', 'contrast']);
function changeTheme(theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', darkThemes.has(theme));
  themeChoices.get(theme).checked = true;
  localStorage.theme = theme;
}
changeTheme(themeChoices.has(localStorage.theme) ? localStorage.theme : 'light');
readingTheme.onchange = (event) => changeTheme(event.target.value);
document.querySelector('.theme').onclick = () =>
  changeTheme(darkThemes.has(document.documentElement.dataset.theme) ? 'light' : 'dark');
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
    if (doc.thumbnail) cover = await doc.thumbnail().catch(() => null);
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
      marks: [], // Older versions expect this field when opening the same library.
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
  for (const el of $('categories').querySelectorAll('[data-filter]'))
    el.classList.toggle('selected', el.dataset.filter === value);
  research.hide();
}
function reset() {
  $('query').value = '';
  formatFilter = 'all';
  setCollection('all');
  draw();
}
$('categories').onclick = (e) => {
  const filter = e.target.closest('button')?.dataset.filter;
  if (filter) {
    setCollection(filter);
    draw();
    if (filter === 'summaries') refreshSummaryCollection();
    $('scroll').scrollTop = 0;
  }
};
$('formatFilters').onclick = (e) => {
  const format = e.target.closest('button')?.dataset.format;
  if (!format) return;
  formatFilter = format;
  draw();
  $('scroll').scrollTop = 0;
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
  finish.prepend(createElement(book.finished ? BookOpen : CircleCheck));
  const search = button('پژوهش در این کتاب', () => {
    $('panel').close();
    research.open(book);
  });
  search.prepend(createElement(Search));
  const remove = button(
    'حذف از کتابخانه',
    () => {
      panel(
        'حذف «' + book.title + '»؟',
        node(
          'p',
          'hint',
          'نسخهٔ داخل کتابخانه، یادداشت‌ها، هایلایت‌ها، ترجمه‌ها، خلاصه‌ها و پیش‌نویس‌ها حذف می‌شوند. فایل اصلی در جای خود می‌ماند.',
        ),
        button('انصراف', () => $('panel').close()),
        button(
          'حذف کتاب',
          async () => {
            try {
              await research.remove(book.id, true);
            } catch {
              notify('حذف نمایه ممکن نشد. دوباره تلاش کنید.');
              return;
            }
            const tx = db.transaction(['books', 'files', 'drafts', 'vectors'], 'readwrite');
            for (const store of ['books', 'files']) tx.objectStore(store).delete(book.id);
            for (const store of ['drafts', 'vectors'])
              tx.objectStore(store).delete(IDBKeyRange.bound(book.id + ':', book.id + ':\uffff'));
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
  panel(book.title, finish, search, remove);
}

function card(book) {
  const container = node('div', 'card');
  const savedPane = savedCollections.has(collection) ? collection : null;
  const open = button(book.title, () => read(book, undefined, savedPane), null, 'book');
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
  const actions = node('div', 'book-actions');
  actions.append(
    heart,
    button('پژوهش در این کتاب', () => research.open(book), Search, 'book-research'),
    button('گزینه‌های کتاب', () => options(book), Ellipsis, 'more'),
  );
  actions.lastElementChild.setAttribute('aria-haspopup', 'dialog');
  container.append(open, actions);
  return container;
}
async function refreshSummaryCollection() {
  const request = ++summaryCollectionRequest;
  try {
    const ids = await assistant.summaryBookIds();
    if (request !== summaryCollectionRequest) return;
    summaryBooks = ids;
  } catch {
    if (request !== summaryCollectionRequest) return;
    summaryBooks ??= new Set();
    if (collection === 'summaries') notify('فهرست کتاب‌های دارای خلاصه خوانده نشد.');
  }
  if (collection === 'summaries') draw();
}
function draw() {
  const query = searchKey($('query').value);
  const filters = {
    all: () => true,
    reading: (b) => b.opened && !b.finished,
    star: (b) => b.star,
    finished: (b) => b.finished,
    highlights: (b) => !!b.notes?.length,
    notes: (b) => b.notes?.some((note) => note.comment),
    summaries: (b) => summaryBooks?.has(b.id),
  };
  const match = filters[collection];
  const compare = {
    added: (a, b) => b.added - a.added,
    title: (a, b) => a.title.localeCompare(b.title, 'fa'),
    recent: (a, b) => b.opened - a.opened || b.added - a.added,
  };
  const subset = books
    .filter((b) =>
      match(b) && (formatFilter === 'all' || b.format === formatFilter) && searchKey(b.title + ' ' + b.author).includes(query),
    )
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
      : $('categories').querySelector('[data-filter].selected').textContent;
  $('count').textContent = fa(subset.length) + ' کتاب';
  for (const button of $('formatFilters').querySelectorAll('button')) {
    const selected = button.dataset.format === formatFilter;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
  $('shelf').classList.toggle('rows', list);
  $('grid').classList.toggle('selected', !list);
  $('list').classList.toggle('selected', list);
  $('shelf').replaceChildren(...subset.map(card));
  $('empty').hidden = !!subset.length;
  const loadingSummaries = collection === 'summaries' && !summaryBooks;
  $('empty').querySelector('h3').textContent = loadingSummaries
    ? 'در حال خواندن خلاصه‌ها…'
    : query
      ? 'کتابی پیدا نشد'
      : books.length
        ? 'هنوز کتابی در این بخش نیست'
        : 'یک فایل PDF یا EPUB اینجا رها کنید';
  const action = $('empty').querySelector('button');
  action.hidden = loadingSummaries;
  action.textContent = books.length ? 'نمایش همهٔ کتاب‌ها' : 'انتخاب فایل';
  action.onclick = books.length ? reset : () => $('files').click();
}

const view = $('viewport');
let pdfScroll;
const pdfRows = new WeakMap();
let chapterRanges = [];
const reading = setupReading({ $, current: () => active, continuous: () => pdfScroll, render, fa });
const footerToggle = $('footerToggle');
const footerControls = $('footerControls');
function setFooterExpanded(expanded) {
  const offset = view.scrollTop;
  $('reader').classList.toggle('footer-collapsed', !expanded);
  footerControls.inert = !expanded;
  const label = expanded ? 'جمع‌کردن نوار پایین' : 'باز کردن نوار پایین';
  footerToggle.title = label;
  footerToggle.setAttribute('aria-label', label);
  footerToggle.setAttribute('aria-expanded', String(expanded));
  if (active) view.scrollTop = offset;
  pdfScroll?.schedule();
}
setFooterExpanded(localStorage.readerFooter !== 'collapsed');
footerToggle.onclick = () => {
  const expanded = footerToggle.getAttribute('aria-expanded') === 'false';
  setFooterExpanded(expanded);
  localStorage.readerFooter = expanded ? 'expanded' : 'collapsed';
};
const highlights = setupHighlights({
  $,
  node,
  button,
  panel,
  notify,
  share: setupQuoteImage({ $ }),
  current: () => ({ source, active }),
  continuous: () => pdfScroll,
  update: (book) => save(book).then(() => research.sync(book.id, 'highlights')),
  openPart: (part, translated) => (translated ? bilingual.switchTo('fa', part) : render(part, 0, '', true)),
  openHighlights: () => setPane('highlights'),
  openNotes: () => {
    if (!$('reader').classList.contains('focus') && pane !== 'notes') setPane('notes');
  },
});
let positionTimer;
function storePosition() {
  clearTimeout(positionTimer);
  if (!active || rendering || summaryEntry) return;
  if (pdfScroll) syncPdfPosition();
  else active.offset = view.scrollTop / Math.max(1, view.scrollHeight - view.clientHeight);
  if (active.format === 'PDF') active.continuousPdf = !!pdfScroll;
  save(active);
}
view.onscroll = () => {
  if (!active || rendering || summaryEntry) return;
  if (pdfScroll) syncPdfPosition();
  reading.refresh();
  clearTimeout(positionTimer);
  positionTimer = setTimeout(storePosition, 220);
};
window.addEventListener('pagehide', storePosition);
async function read(book, hit, savedPane) {
  if (active) return;
  active = book;
  try {
    source = await openDocument(await db.get('files', book.id), book.format);
    chapterRanges = (await source.chapters?.()) ?? [];
    book.opened = Date.now();
    $('booktitle').textContent = book.title;
    const pdf = book.format === 'PDF';
    $('summary').querySelector('span').textContent = pdf ? 'خلاصهٔ این صفحه' : 'خلاصهٔ این فصل';
    $('scope').options[1].textContent = pdf ? 'فصل یا صفحهٔ فعلی' : 'این فصل';
    $('filterSections').placeholder = chapterRanges.length
      ? 'نام فصل یا شمارهٔ صفحه…'
      : pdf ? 'شمارهٔ صفحه…' : 'پیدا کردن فصل…';
    $('filterSections').value = '';
    drawChapters();
    $('library').hidden = true;
    $('reader').hidden = false;
    if (hit?.language === 'fa') book.language = 'fa';
    await render(
      hit ? hit.section - 1 : book.position,
      hit ? 0 : book.offset,
      '',
      !!hit && hit.language !== 'fa',
    );
    if (savedPane && active === book) setPane(savedPane);
    if (hit && active === book)
      search.reveal(hit).catch(() => notify('بخش باز شد، اما تعیین محل دقیق متن ممکن نشد.'));
  } catch {
    active = null;
    notify('باز کردن کتاب ممکن نشد.');
  }
}
let positionRevision = 0;
function showPosition(index) {
  const revision = ++positionRevision;
  const moved = active.position !== index;
  active.position = index;
  reading.begin();
  if (source.chapter) {
    source.chapter(index).then((range) => {
      if (revision !== positionRevision || !active) return;
      reading.chapter(range);
      const isChapter = range.end - range.start > 1;
      $('summary').querySelector('span').textContent = isChapter ? 'خلاصهٔ این فصل' : 'خلاصهٔ این صفحه';
      $('scope').options[1].textContent = isChapter ? 'این فصل' : 'این صفحه';
    });
  }
  if (moved) {
    updateChapter();
    if (pane === 'highlights') highlights.markChapter();
    search.partChanged();
  }
  $('focusPrev').disabled = $('prev').disabled = index === 0;
  $('focusNext').disabled = index === active.count - 1;
  $('next').disabled = index === active.count - 1 && active.finished;
  $('next').firstChild.textContent = index === active.count - 1 ? 'پایان' : 'بعدی';
}
function syncPdfPosition() {
  pdfScroll.schedule();
  const index = pdfScroll.position();
  if (index !== active.position) {
    CSS.highlights.delete('found');
    showPosition(index);
    showPdfLanguage(index);
  }
  active.offset = pdfScroll.span(index) ? pdfScroll.fraction(index) : 0;
}
function showPdfLanguage(index) {
  const rows = pdfRows.get(pdfScroll.rendered.get(index)) ?? [];
  bilingual.show({ language: pdfScroll.language, rows });
}
function clearPdfScroll() {
  const previous = pdfScroll;
  pdfScroll = null;
  previous?.dispose();
}
function drawReaderSummary() {
  $('readerSummaryTitle').textContent = summaryEntry.record.title || source.labels[summaryEntry.start];
  $('readerSummaryContent').innerHTML = markdown.render(summaryEntry.record.text);
  $('summaryBadge').textContent = summaryEntry.record.partial ? 'خلاصهٔ ناتمام' : 'خلاصه';
}
function showReaderSummary(entry) {
  if (!active) return;
  if (!summaryEntry) {
    storePosition();
    ++renderId;
    rendering = false;
    highlights.reset();
    CSS.highlights.clear();
    getSelection().removeAllRanges();
    clearPdfScroll();
    $('page').replaceChildren();
    $('reader').classList.remove('focus', 'awake');
  }
  summaryEntry = entry;
  $('reader').classList.add('reading-summary');
  $('page').hidden = true;
  $('summaryPage').hidden = false;
  $('summaryBadge').hidden = $('returnToText').hidden = $('manageSummary').hidden = false;
  drawReaderSummary();
  if (pane && pane !== 'summaries') setPane('summaries');
  view.scrollTop = view.scrollLeft = 0;
  view.focus({ preventScroll: true });
}
function clearReaderSummary() {
  if (!summaryEntry) return;
  summaryEntry = null;
  $('reader').classList.remove('reading-summary');
  $('summaryPage').hidden = true;
  $('readerSummaryContent').replaceChildren();
  $('summaryBadge').hidden = $('returnToText').hidden = $('manageSummary').hidden = true;
  $('page').hidden = false;
}
$('returnToText').onclick = () => render(active.position, active.offset, '', $('languageMode').value === 'source');
$('manageSummary').onclick = () => $('summary').click();
async function render(index, offset = 0, fragment = '', originalOnly = false) {
  if (!source || index < 0 || index >= active.count) return;
  clearReaderSummary();
  const id = ++renderId;
  const legacyOffset = !!offset && !active.continuousPdf;
  rendering = true;
  highlights.reset();
  CSS.highlights.clear();
  if (!pdfScroll) $('page').textContent = '…';
  showPosition(index);
  active.offset = offset;
  $('page').style.setProperty('--size', size + 'px');
  view.style.setProperty('--size', size + 'px');
  try {
    const page = $('page');
    if (active.format === 'PDF') {
      const book = active;
      const documentSource = source;
      const language = (originalOnly ? 'source' : book.language || pdfScroll?.language)
        || (await bilingual.preference(book, index, false)).language;
      if (id !== renderId) return;
      const width = Math.max(1, Math.round(Math.min(800, view.clientWidth - 48) * (language === 'fa' ? 1 : zoom)));
      if (pdfScroll?.language !== language) {
        clearPdfScroll();
        pdfScroll = createPdfScroll({
          labels: documentSource.labels, language, view, page,
          loadPage: async (part, pageWidth, signal) => {
            const preferred = language === 'source'
              ? await bilingual.preference(book, part, true)
              : { language, rows: [] };
            signal.throwIfAborted();
            const displayed = await bilingual.page(book, documentSource, part, pageWidth, false, preferred, signal);
            pdfRows.set(displayed.root, displayed.rows);
            return displayed.root;
          },
          onPagesChanged: (part) => {
            if (!pdfScroll) return;
            if (part === active.position) showPdfLanguage(part);
            highlights.paint();
          },
        });
      }
      await pdfScroll.go(index, offset, width, legacyOffset);
      if (id !== renderId) return;
      showPdfLanguage(index);
      highlights.paint();
    } else {
      const displayed = await bilingual.page(active, source, index, undefined, originalOnly);
      if (id !== renderId) return;
      bilingual.show(displayed);
      page.replaceChildren(displayed.root);
      await Promise.allSettled([
        document.fonts.ready,
        ...Array.from(page.querySelectorAll('img'), (img) => img.decode()),
      ]);
      if (id !== renderId) return;
      decorateImages(page);
      highlights.paint();
      view.scrollTop = offset * (view.scrollHeight - view.clientHeight);
    }
    view.scrollLeft = (view.scrollWidth - view.clientWidth) / 2;
    if (fragment)
      [...page.querySelectorAll('[data-anchor]')]
        .find((el) => el.dataset.anchor === fragment)
        ?.scrollIntoView();
    if (pane === 'find') search.locate();
    if (!$('sidebar').contains(document.activeElement) && !$('readingOptions').matches(':popover-open'))
      view.focus({ preventScroll: true });
  } catch {
    if (id === renderId) {
      clearPdfScroll();
      $('page').textContent = 'نمایش این بخش ممکن نشد.';
    }
  } finally {
    if (id === renderId) {
      rendering = false;
      storePosition();
      reading.refresh();
    }
  }
}
$('back').onclick = () => {
  storePosition();
  clearReaderSummary();
  ++renderId;
  ++positionRevision;
  clearTimeout(focusTimer);
  $('reader').classList.remove('focus', 'awake');
  if ($('readingOptions').matches(':popover-open')) $('readingOptions').hidePopover();
  highlights.reset();
  search.reset();
  setPane(null, false);
  chapterRanges = [];
  $('chapters').replaceChildren();
  $('highlightsPane').replaceChildren();
  $('notesPane').replaceChildren();
  $('summariesPane').replaceChildren();
  clearPdfScroll();
  source.dispose();
  source = active = null;
  $('page').replaceChildren();
  $('reader').hidden = true;
  $('library').hidden = false;
  draw();
  if (collection === 'summaries') refreshSummaryCollection();
};
$('page').onclick = (e) => {
  const link = e.target.closest('[data-target]');
  if (link && getSelection().isCollapsed) render(Number(link.dataset.target), 0, link.dataset.fragment);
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
let pane = null;
const search = setupSearch({
  $,
  db,
  hasIndex: (id) => research.hasIndex(id),
  current: () => ({ source, active }),
  displayed: () => pdfScroll ? pdfScroll.rendered.get(active.position) : $('page'),
  minScrollTop: () => pdfScroll?.top(active.position) ?? 0,
  render: (index, language) => {
    if (language === 'fa') active.language = 'fa';
    return render(index, 0, '', language !== 'fa');
  },
  textRange,
  fa,
});
function updateChapter() {
  const list = $('chapters');
  const current = list.querySelector('.selected');
  const index = active.position;
  const chapter = chapterRanges.findLast((range) => range.start <= index);
  const rowAt = (part) => list.querySelector('[data-part="' + part + '"]');
  let target = rowAt(index);
  if (!target && chapter) {
    const row = rowAt(chapter.start);
    if (row && index < Number(row.dataset.end)) target = row;
  }
  if (target === current) return;
  current?.classList.remove('selected');
  current?.removeAttribute('aria-current');
  if (!target) return;
  target.classList.add('selected');
  target.setAttribute('aria-current', 'location');
  if (!list.clientHeight) return;
  const top = list.getBoundingClientRect().top + list.clientTop;
  const bottom = top + list.clientHeight;
  const bounds = target.getBoundingClientRect();
  if (bounds.top < top) list.scrollTop += bounds.top - top;
  else if (bounds.bottom > bottom) list.scrollTop += bounds.bottom - bottom;
}
let chapterStatusRequest = 0;
async function refreshChapterStatus() {
  const book = active;
  if (!book || pane !== 'chapters') return;
  const request = ++chapterStatusRequest;
  try {
    const progress = await translation(book.id, 'progress');
    if (active !== book || request !== chapterStatusRequest) return;
    const complete = new Set(
      progress.filter(({ total, done }) => total > 0 && done === total).map(({ part }) => part),
    );
    for (const badge of $('chapters').querySelectorAll('.chapter-translation')) {
      const { part, end } = badge.parentElement.dataset;
      let next = Number(part);
      while (next < Number(end) && complete.has(next)) next++;
      badge.hidden = next < Number(end);
    }
  } catch {
    // Translation status is optional. The table of contents still works.
  }
}
function drawChapters() {
  const rows = document.createDocumentFragment();
  const term = searchKey($('filterSections').value);
  const outlined = chapterRanges.length > 0;
  const pageNumber = outlined && /^\d+$/.test(term) ? Number(term) : null;
  function addRow({ start, end, label }, showPage) {
    const row = button(label, () => render(start));
    row.dataset.part = start;
    row.dataset.end = end;
    const title = node('span', '', label);
    title.dir = 'auto';
    const badge = node('small', 'chapter-translation', 'ترجمهٔ کامل');
    badge.hidden = true;
    const caption = node('span', 'chapter-caption');
    caption.append(title);
    if (showPage) caption.append(node('small', '', source.labels[start]));
    row.replaceChildren(caption, badge);
    rows.append(row);
  }
  if (pageNumber !== null) {
    const start = pageNumber - 1;
    if (source.labels[start]) addRow({ start, end: start + 1, label: source.labels[start] });
  } else if (outlined) {
    for (const range of chapterRanges) {
      if (!term || searchKey(range.label).includes(term)) addRow(range, true);
    }
  } else {
    source.labels.forEach((label, start) => {
      if (!term || searchKey(label + ' ' + (start + 1)).includes(term))
        addRow({ start, end: start + 1, label });
    });
  }
  if (!rows.childNodes.length)
    rows.append(
      node('p', 'hint', term ? 'موردی پیدا نشد.' : 'فهرست این کتاب خالی است.'),
    );
  $('chapters').replaceChildren(rows);
  updateChapter();
  refreshChapterStatus();
}
window.addEventListener('focus', refreshChapterStatus);
$('assistant').addEventListener('close', refreshChapterStatus);
$('translationEdit').addEventListener('close', refreshChapterStatus);
const sidebar = $('sidebar');
const sidebarGrip = $('sidebarGrip');
const sidebarTabs = $('sidebarTabs');
const sidebarTabIndicator = $('sidebarTabIndicator');
function positionSidebarTab() {
  const tab = sidebarTabs.querySelector('.selected');
  if (!tab || !sidebarTabs.offsetWidth) return;
  const bounds = tab.getBoundingClientRect();
  const tabsBounds = sidebarTabs.getBoundingClientRect();
  sidebarTabIndicator.style.width = bounds.width + 'px';
  sidebarTabIndicator.style.transform = 'translateX(' + (bounds.left - tabsBounds.left) + 'px)';
  sidebarTabIndicator.hidden = false;
  const scroller = sidebarTabs.parentElement;
  const visible = scroller.getBoundingClientRect();
  if (bounds.left < visible.left) scroller.scrollLeft += bounds.left - visible.left;
  else if (bounds.right > visible.right) scroller.scrollLeft += bounds.right - visible.right;
}
new ResizeObserver(positionSidebarTab).observe(sidebarTabs.parentElement);
document.fonts.ready.then(positionSidebarTab);
const savedSidebarWidth = Number(localStorage.readerSidebarWidth);
if (Number.isFinite(savedSidebarWidth) && savedSidebarWidth > 0)
  sidebar.style.setProperty('--sidebar-width', savedSidebarWidth + 'px');
let sidebarDrag;
function sidebarWidthLimits() {
  const style = getComputedStyle(sidebar);
  const min = parseFloat(style.getPropertyValue('--sidebar-min'));
  const max = Math.min(
    parseFloat(style.getPropertyValue('--sidebar-max')),
    $('workspace').clientWidth - parseFloat(style.getPropertyValue('--reader-min')),
  );
  return { min, max: Math.max(min, max) };
}
function refreshSidebarGrip() {
  const { min, max } = sidebarWidthLimits();
  sidebarGrip.setAttribute('aria-valuemin', min);
  sidebarGrip.setAttribute('aria-valuemax', max);
  sidebarGrip.setAttribute('aria-valuenow', sidebar.offsetWidth);
}
function resizeSidebar(width) {
  const { min, max } = sidebarWidthLimits();
  const clamped = Math.round(Math.max(min, Math.min(max, width)));
  if (clamped === sidebar.offsetWidth) return;
  sidebar.style.setProperty('--sidebar-width', clamped + 'px');
  refreshSidebarGrip();
}
function resizeReadingView(offset) {
  if (summaryEntry) return;
  if (active.format === 'PDF') render(active.position, offset, '', pdfScroll?.language === 'source');
  else view.scrollTop = offset * (view.scrollHeight - view.clientHeight);
}
function commitSidebarWidth(previousWidth, offset) {
  if (!active || !sidebar.offsetWidth || previousWidth === sidebar.offsetWidth) return;
  localStorage.readerSidebarWidth = sidebar.offsetWidth;
  resizeReadingView(offset);
}
sidebarGrip.onpointerdown = (event) => {
  if (event.button !== 0 || !active || sidebarDrag) return;
  event.preventDefault();
  storePosition();
  sidebarDrag = { pointer: event.pointerId, x: event.clientX, width: sidebar.offsetWidth, offset: active.offset };
  sidebarGrip.setPointerCapture(event.pointerId);
  sidebar.classList.add('resizing');
};
document.addEventListener('pointermove', (event) => {
  if (sidebarDrag?.pointer === event.pointerId)
    resizeSidebar(sidebarDrag.width + sidebarDrag.x - event.clientX);
});
function finishSidebarDrag(event) {
  if (!sidebarDrag || (event.type !== 'blur' && sidebarDrag.pointer !== event.pointerId)) return;
  const { width, x, offset } = sidebarDrag;
  sidebarDrag = null;
  sidebar.classList.remove('resizing');
  if (event.type === 'pointerup') resizeSidebar(width + x - event.clientX);
  commitSidebarWidth(width, offset);
}
document.addEventListener('pointerup', finishSidebarDrag);
document.addEventListener('pointercancel', finishSidebarDrag);
window.addEventListener('blur', finishSidebarDrag);
sidebarGrip.onkeydown = (event) => {
  if (!active || sidebarDrag) return;
  const width = sidebar.offsetWidth;
  const { min, max } = sidebarWidthLimits();
  const target = { ArrowLeft: width + 24, ArrowRight: width - 24, Home: min, End: max }[event.key];
  if (target === undefined) return;
  event.preventDefault();
  storePosition();
  resizeSidebar(target);
  commitSidebarWidth(width, active.offset);
};
function setPane(next, resize = true) {
  const leaveSummary = summaryEntry && next && next !== 'summaries';
  const wasOpen = !!pane;
  if (resize && !rendering) storePosition();
  if (pane === 'find' && next !== 'find') {
    search.hide();
  }
  pane = next;
  sidebar.hidden = !next;
  if (next) refreshSidebarGrip();
  $('sections').hidden = next !== 'chapters';
  $('highlightsPane').hidden = next !== 'highlights';
  $('notesPane').hidden = next !== 'notes';
  $('summariesPane').hidden = next !== 'summaries';
  $('findPane').hidden = next !== 'find';
  for (const [id, type] of Object.entries({
    chaptersTab: 'chapters',
    highlightsTab: 'highlights',
    notesTab: 'notes',
    findTab: 'find',
    summariesTab: 'summaries',
  })) {
    $(id).classList.toggle('selected', type === next);
    $(id).setAttribute('aria-pressed', String(type === next));
  }
  if (next) positionSidebarTab();
  else sidebarTabIndicator.hidden = true;
  for (const [id, on] of [
    ['toc', !!next && next !== 'find'],
    ['searchBook', next === 'find'],
  ]) {
    $(id).classList.toggle('selected', on);
    $(id).setAttribute('aria-expanded', String(on));
  }
  if (!resize) return;
  if (leaveSummary) $('returnToText').click();
  else if (wasOpen !== !!next) resizeReadingView(active.offset);
  if (next === 'find') search.open();
  else if (next === 'highlights') highlights.drawHighlights(true);
  else if (next === 'notes') highlights.drawNotes();
  else if (next === 'summaries') assistant.listSummaries();
  else if (next) {
    $('filterSections').value = '';
    drawChapters();
  } else view.focus({ preventScroll: true });
}
$('filterSections').oninput = drawChapters;
$('hideSidebar').onclick = () => setPane(null);
$('chaptersTab').onclick = () => setPane('chapters');
$('highlightsTab').onclick = () => setPane('highlights');
$('notesTab').onclick = () => setPane('notes');
$('summariesTab').onclick = () => setPane('summaries');
$('findTab').onclick = () => setPane('find');
$('toc').onclick = () => setPane(pane && pane !== 'find' ? null : 'chapters');
$('searchBook').onclick = () => setPane(pane === 'find' ? null : 'find');
const reader = $('reader');
let focusTimer;
function wakeControls() {
  if (!reader.classList.contains('focus')) return;
  reader.classList.add('awake');
  clearTimeout(focusTimer);
  focusTimer = setTimeout(() => reader.classList.remove('awake'), 1700);
}
function toggleFocus() {
  if (!active || !source || summaryEntry) return;
  storePosition();
  highlights.dismiss();
  if ($('readingOptions').matches(':popover-open')) $('readingOptions').hidePopover();
  const oldWidth = view.clientWidth;
  const on = reader.classList.toggle('focus');
  if (on) wakeControls();
  else reader.classList.remove('awake');
  view.focus({ preventScroll: true });
  if (active.format === 'PDF' && (pdfScroll || oldWidth !== view.clientWidth)) resizeReadingView(active.offset);
  else view.scrollTop = active.offset * (view.scrollHeight - view.clientHeight);
}
reader.addEventListener('pointermove', wakeControls);
reader.addEventListener('pointerdown', wakeControls);
$('focusMode').onclick = $('exitFocus').onclick = toggleFocus;
$('focusPrev').onclick = () => $('prev').click();
$('focusNext').onclick = () => $('next').click();

const zooming = () => !summaryEntry && active.format === 'PDF' && $('languageMode').value !== 'fa';
function showSize() {
  const pdf = zooming();
  $('sizeLabel').textContent = pdf ? 'بزرگ‌نمایی صفحه' : 'اندازهٔ متن';
  $('sizeValue').textContent = pdf ? fa(Math.round(zoom * 100)) + '٪' : fa(size);
  $('smaller').disabled = pdf ? zoom <= 0.5 : size <= 14;
  $('larger').disabled = pdf ? zoom >= 3 : size >= 40;
}
$('readingOptions').addEventListener('beforetoggle', (e) => {
  if (e.newState === 'open') {
    showSize();
    if (summaryEntry) $('pdfWidthHint').hidden = true;
  }
});
$('smaller').onclick = $('larger').onclick = (e) => {
  storePosition();
  const step = e.currentTarget.id === 'larger' ? 1 : -1;
  if (zooming()) {
    localStorage.zoom = zoom = Math.max(0.5, Math.min(3, zoom + step * 0.15));
    resizeReadingView(active.offset);
  } else {
    const offset = summaryEntry ? view.scrollTop / Math.max(1, view.scrollHeight - view.clientHeight) : active.offset;
    localStorage.size = size = Math.max(14, Math.min(40, size + step * 2));
    $('page').style.setProperty('--size', size + 'px');
    view.style.setProperty('--size', size + 'px');
    if (pdfScroll) pdfScroll.reflow(active.position, offset);
    else view.scrollTop = offset * (view.scrollHeight - view.clientHeight);
  }
  showSize();
};
let resizing;
window.onresize = () => {
  if (pane && sidebar.offsetWidth) refreshSidebarGrip();
  clearTimeout(resizing);
  resizing = setTimeout(() => {
    if (active?.format === 'PDF' && source) resizeReadingView(active.offset);
  }, 200);
};
function textRange(root, start, end) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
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
document.onkeydown = (e) => {
  if (
    e.defaultPrevented ||
    e.target.closest?.('select, option') ||
    document.querySelector('dialog[open], select:open')
  )
    return;
  if (!$('settings').hidden) {
    if (e.key === 'Escape') {
      e.preventDefault();
      research.back();
    } else if ((e.ctrlKey || e.metaKey) && ['KeyK', 'KeyF'].includes(e.code)) {
      e.preventDefault();
      $('pickBooks').click();
      $('sourceFilter').focus();
    }
    return;
  }
  if (e.ctrlKey || e.metaKey) {
    if (['KeyK', 'KeyF'].includes(e.code)) {
      e.preventDefault();
      if (active && source) {
        if (reader.classList.contains('focus')) toggleFocus();
        setPane('find');
      } else if (!$('research').hidden) research.find();
      else $('query').focus();
    }
    if (!active && e.code === 'KeyO') {
      e.preventDefault();
      $('add').click();
    }
    return;
  }
  if (active && e.key === 'Escape') {
    if ($('readingOptions').matches(':popover-open')) return;
    if (summaryEntry) {
      e.preventDefault();
      return $('returnToText').click();
    }
    if (highlights.dismiss()) {
      e.preventDefault();
      return;
    }
  }
  if (
    active &&
    source &&
    ((e.key === 'Escape' && reader.classList.contains('focus')) ||
      (e.code === 'KeyF' && !e.altKey && !e.target.matches('input,textarea,select,[contenteditable]')))
  ) {
    e.preventDefault();
    if (!e.repeat) toggleFocus();
    return;
  }
  if (active && pane && e.key === 'Escape') {
    e.preventDefault();
    return setPane(null);
  }
  if (!active || !source || e.target.matches('input,select,textarea')) return;
  if (summaryEntry) return;
  if (e.key === 'Escape') $('back').click();
  if (e.key === 'ArrowLeft' && active.position + 1 < active.count) $('next').click();
  if (e.key === 'ArrowRight') $('prev').click();
};

const research = setupResearch({ $, db, books, read, assistant, node, notify, fa, searchKey });
if (!(await db.get('settings', 'sampleTranslationsV1'))) {
  $('add').disabled = true;
  try {
    if (!(await db.get('settings', 'initialized'))) {
      await document.fonts.load('750 54px Vazir', 'کتاب');
      for (const [i, { file }] of samples.entries()) {
        const response = await fetch(file);
        if (!response.ok) throw Error('Could not load sample ' + file);
        await addBook(new File([await response.blob()], file), i);
      }
      await db.put('settings', true, 'initialized');
    }
    for (const { id, translations } of samples) {
      const book = books.find((book) => book.id === id);
      if (!book) continue;
      const doc = await openDocument(await db.get('files', id), book.format);
      try {
        if (doc.labels.length !== translations.length) throw Error('Sample section count changed.');
        const pages = [];
        for (const [part, lines] of translations.entries()) {
          pages.push({ ...await pageSource(book, doc, part), translations: lines });
        }
        await translation(id, 'seedSample', { pages });
      } finally {
        await doc.dispose();
      }
    }
    await db.put('settings', true, 'sampleTranslationsV1');
  } catch (error) {
    notify('بارگذاری نمونه‌ها کامل نشد.');
    console.error(error);
  } finally {
    $('add').disabled = false;
  }
}
draw();
research.init();
