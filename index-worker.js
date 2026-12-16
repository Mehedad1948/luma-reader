import { purgeTranslations, translationRequest } from './translation-store.js';
import { summaryRequest } from './summary-store.js';
import { parentPort, workerData } from 'node:worker_threads';
import { openIndex, atomic, floats, search } from './catalog.js';
import { normalize } from './passages.js';
import { pendingTranslation, putTranslationVectors, translatedResults } from './translation-search.js';
const db = openIndex(workerData);
function check(ok) {
  if (!ok) throw Error('Invalid index request');
}
const str = (s, max = 2048) => typeof s === 'string' && s.length <= max;
const int = (n) => Number.isSafeInteger(n) && n >= 0;
function status() {
  return {
    ...db.prepare('SELECT enabled,paused FROM settings').get(),
    bytes: db.prepare('SELECT page_count * page_size AS n FROM pragma_page_count,pragma_page_size').get().n,
    items: db
      .prepare(
        'SELECT id,done,cursor,pieces,shared,highlights,summaries,EXISTS(SELECT 1 FROM translation_access WHERE book=books.id) AS translations FROM books',
      )
      .all(),
  };
}
function perform({ action, id, ...a }) {
  if (action === 'status') return status();
  if (action === 'settings') {
    check(['enabled', 'paused'].includes(a.key) && typeof a.value === 'boolean');
    db.prepare('UPDATE settings SET ' + a.key + '=?').run(+a.value);
    return status();
  }
  if (action === 'pendingTranslation' || action === 'searchTranslations') {
    check(
      (!id || /^[0-9a-f]{64}$/.test(id)) &&
        ((a.start === undefined && a.end === undefined) || (int(a.start) && int(a.end) && a.end > a.start)),
    );
    const scope = { bookId: id, start: a.start, end: a.end, indexedOnly: !a.reader };
    if (action === 'pendingTranslation') return pendingTranslation(db, scope);
    check(
      str(a.query, 512) && (!a.vector || (a.vector instanceof Float32Array && a.vector.length === 384)),
    );
    return translatedResults(db, { ...scope, query: a.query, limit: 20 }, a.vector);
  }
  if (action === 'putTranslationVectors') return putTranslationVectors(db, { ...a, bookId: id });
  if (action === 'search') {
    check(
      str(a.query, 512) &&
        (!id || /^[0-9a-f]{64}$/.test(id)) &&
        (!a.vector || (a.vector instanceof Float32Array && a.vector.length === 384)),
    );
    return search(
      db,
      { bookId: id, query: a.query, language: a.language, indexedOnly: true, limit: 12 },
      a.vector,
      false,
    );
  }
  if (action === 'summaryBookIds')
    return db.prepare('SELECT DISTINCT book FROM summary_jobs WHERE text IS NOT NULL').all().map(({ book }) => book);
  check(/^[0-9a-f]{64}$/.test(id));
  if (['startSummary', 'summaryStatus', 'summaryResults'].includes(action))
    return summaryRequest(db, id, { action, ...a });
  if (action === 'translation') return translationRequest(db, id, a);
  if (action === 'remove') {
    if (a.deleteBook === true) {
      purgeTranslations(db, id);
      db.prepare('DELETE FROM summary_jobs WHERE book=?').run(id);
    }
    db.prepare('DELETE FROM books WHERE id=?').run(id);
    return status();
  }
  if (action === 'add') {
    check(
      str(a.title) && str(a.author) && ['EPUB', 'PDF'].includes(a.format) && int(a.total) && a.total > 0,
    );
    db.prepare('INSERT OR IGNORE INTO books(id,title,author,format,total) VALUES(?,?,?,?,?)').run(
      id,
      a.title,
      a.author,
      a.format,
      a.total,
    );
    return status();
  }
  const b = db.prepare('SELECT * FROM books WHERE id=?').get(id);
  if (action === 'vectors')
    return !b
      ? []
      : db
          .prepare('SELECT vector FROM passages WHERE book=? AND part=? ORDER BY seq')
          .all(id, a.part)
          .map((r) => floats(r.vector));
  check(b);
  if (action === 'grant') {
    if (a.key === 'translations') {
      check(typeof a.value === 'boolean' && b.shared);
      db.prepare(
        a.value
          ? 'INSERT OR IGNORE INTO translation_access VALUES(?)'
          : 'DELETE FROM translation_access WHERE book=?',
      ).run(id);
      return status();
    }
    check(['shared', 'highlights', 'summaries'].includes(a.key) && typeof a.value === 'boolean');
    db.prepare('UPDATE books SET ' + a.key + '=? WHERE id=?').run(+a.value, id);
    if (!a.value) {
      if (a.key === 'shared') {
        db.prepare('DELETE FROM translation_access WHERE book=?').run(id);
        db.prepare('UPDATE books SET highlights=0,summaries=0 WHERE id=?').run(id);
        db.prepare('DELETE FROM extras WHERE book=?').run(id);
      } else db.prepare('DELETE FROM extras WHERE book=? AND kind=?').run(id, a.key);
    }
    return status();
  }
  if (action === 'extras') {
    check(['highlights', 'summaries'].includes(a.kind));
    if (!b.shared || !b[a.kind]) return;
    db.prepare('DELETE FROM extras WHERE book=? AND kind=?').run(id, a.kind);
    const insert = db.prepare('INSERT INTO extras VALUES(?,?,?,?,?)');
    for (const entry of a.entries) {
      check(int(entry.start) && int(entry.end) && entry.end <= b.total && str(entry.text, 2000000));
      insert.run(id, a.kind, entry.start, entry.end, entry.text);
    }
    return;
  }
  check(
    action === 'batch' &&
      a.part === b.done &&
      a.part < b.total &&
      a.cursor === b.cursor &&
      str(a.label) &&
      str(a.chapter) &&
      int(a.first) &&
      a.first <= b.done &&
      a.batch.length <= 32,
  );
  if (!b.cursor)
    db.prepare('INSERT INTO sections VALUES(?,?,?,?,?)').run(id, a.part, a.label, a.chapter, a.first);
  const insert = db.prepare('INSERT INTO passages VALUES(?,?,?,?,?,?,?)');
  for (const [i, p] of a.batch.entries()) {
    check(str(p.text, 700) && int(p.offset) && p.vector instanceof Float32Array && p.vector.length === 384);
    insert.run(id, a.part, b.cursor + i, p.offset, p.text, normalize(p.text), p.vector);
  }
  const cursor = a.last ? 0 : b.cursor + a.batch.length;
  const done = b.done + (a.last ? 1 : 0);
  db.prepare('UPDATE books SET done=?,cursor=?,pieces=pieces+? WHERE id=?').run(
    done,
    cursor,
    a.batch.length,
    id,
  );
  return { cursor, done, pieces: b.pieces + a.batch.length };
}
parentPort.on('message', ({ ticket, request }) => {
  try {
    const read =
      ['status', 'vectors', 'search', 'pendingTranslation', 'searchTranslations', 'summaryStatus', 'summaryResults', 'summaryBookIds'].includes(
        request.action,
      ) ||
      (request.action === 'translation' && ['progress', 'available', 'read', 'terms'].includes(request.op));
    parentPort.postMessage({
      ticket,
      value: read ? perform(request) : atomic(db, () => perform(request), true),
    });
  } catch (error) {
    parentPort.postMessage({
      ticket,
      error: error.message.startsWith('Translation conflict')
        ? 'هم‌زمان یک ترجمهٔ دیگر ذخیره شده است. بخش را دوباره باز کنید.'
        : error.message === 'Source changed.'
          ? 'متن این بخش با نسخهٔ ذخیره‌شده هم‌خوانی ندارد.'
          : 'عملیات ذخیره یا خواندن انجام نشد. فضای آزاد دستگاه را بررسی کنید.',
    });
  }
});
