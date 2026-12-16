import { initTranslations } from './translation-store.js';
import { initSummaries } from './summary-store.js';
import {
  initTranslationSearch,
  mergeLanguages,
  searchLanguage,
  translatedResults,
  translationCitation,
} from './translation-search.js';
import { DatabaseSync } from 'node:sqlite';
import { normalize, similarity } from './passages.js';

export function openIndex(path, readOnly = false) {
  const db = new DatabaseSync(path, { readOnly, allowExtension: false });
  db.exec('PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF;');
  if (!readOnly)
    db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER DEFAULT 0,paused INTEGER DEFAULT 0);
    INSERT OR IGNORE INTO settings(id) VALUES(1);
    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY, title TEXT, author TEXT, format TEXT,total INTEGER,
      done INTEGER DEFAULT 0, cursor INTEGER DEFAULT 0, pieces INTEGER DEFAULT 0,
      shared INTEGER DEFAULT 0, highlights INTEGER DEFAULT 0, summaries INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sections (
      book TEXT REFERENCES books(id) ON DELETE CASCADE, part INTEGER, label TEXT, chapter TEXT, first INTEGER,
      PRIMARY KEY(book,part)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS passages (
      book TEXT, part INTEGER, seq INTEGER, offset INTEGER, body TEXT, folded TEXT, vector BLOB,
      PRIMARY KEY(book,part,seq), FOREIGN KEY(book,part) REFERENCES sections(book,part) ON DELETE CASCADE
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS extras (
      book TEXT REFERENCES books(id) ON DELETE CASCADE, kind TEXT, part INTEGER, last INTEGER, body TEXT
    );
    CREATE INDEX IF NOT EXISTS extraLookup ON extras(book,kind,part);
  `);
  if (!readOnly) {
    initTranslations(db);
    initSummaries(db);
    initTranslationSearch(db);
  }
  return db;
}

export function atomic(db, fn, write = false) {
  db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function floats(blob) {
  if (blob?.byteLength !== 384 * 4) throw Error('Invalid vector');
  return new Float32Array(blob.buffer, blob.byteOffset, 384);
}

export function permitted(db, book) {
  if (!db.prepare('SELECT enabled FROM settings').get()?.enabled) throw Error('Enable MCP in Luma first.');
  if (book && !db.prepare('SELECT 1 FROM books WHERE id=? AND shared=1').get(book))
    throw Error('Book unavailable.');
}

function citation(r) {
  return {
    bookId: r.book,
    title: r.title,
    author: r.author,
    format: r.format,
    section: r.part + 1,
    chapter: r.chapter,
    chapterStart: r.first + 1,
    ...(r.format === 'PDF' ? { page: r.part + 1 } : {}),
    passage: r.seq + 1,
    offset: r.offset,
    passageId: [r.book, r.part + 1, r.seq + 1].join(':'),
  };
}

const from =
  ' FROM passages p JOIN books b ON p.book=b.id JOIN sections s ON p.book=s.book AND p.part=s.part ';
const fields = 'p.book,p.part,p.seq,p.offset,p.body,s.label,s.chapter,s.first,b.title,b.author,b.format';
// A single incidental word in a longer question should not outrank a cross-language match.
const stopWords = new Set(
  normalize(
    'از به با در که را یا تا و یک این آن چه چرا چگونه کدام درباره است می ها هم برای بر کند شود شده the of to a an and is are how why what when where which for by or in with on from does do it this that',
  ).split(' '),
);
const words = (text) => text.split(/[^\p{L}\p{N}]+/u);
function lexicalBoost(text, needle, terms) {
  if (text.includes(needle)) return words(needle).filter(Boolean).length === 1 ? 0.28 : 0.1;
  if (!terms.length) return 0;
  const tokens = new Set(words(text));
  let count = 0;
  for (const term of terms) if (tokens.has(term)) count++;
  if (count < Math.min(2, terms.length)) return 0;
  return 0.06 * (count / terms.length) ** 2;
}
export function search(db, scope, vector, shared = true) {
  const { bookId, section, query, limit = 8 } = scope;
  const language = searchLanguage(scope.language, query);
  const needle = normalize(query);
  if (!needle) throw Error('Enter searchable text.');
  const terms = [...new Set(words(needle).filter((t) => t.length > 1 && !stopWords.has(t)))].slice(0, 20);
  const translated =
    language === 'source'
      ? []
      : translatedResults(db, { ...scope, limit }, vector, shared, (text) =>
          lexicalBoost(text, needle, terms),
        );
  if (language === 'fa') return mergeLanguages([], translated, limit, true);
  const conditions = ['1'];
  const args = [];
  if (shared) conditions.push('b.shared=1');
  if (bookId) {
    conditions.push('b.id=?');
    args.push(bookId);
  }
  if (section) {
    const row = db.prepare('SELECT first FROM sections WHERE book=? AND part=?').get(bookId, section - 1);
    if (!row) return mergeLanguages([], translated, limit, true);
    conditions.push('s.first=?');
    args.push(row.first);
  }
  if (!vector) {
    conditions.push('instr(p.folded,?)>0');
    args.push(needle);
  }
  const cols = vector ? ',p.vector,p.folded' : '';
  const sql = 'SELECT ' + fields + cols + from + 'WHERE ' + conditions.join(' AND ');
  const hits = [];
  for (const r of db.prepare(sql).iterate(...args)) {
    let score = 1;
    if (vector) {
      score = similarity(vector, floats(r.vector)) + lexicalBoost(r.folded, needle, terms);
    }
    if (hits.length === limit && score <= hits.at(-1).score) continue;
    hits.push({ score, ...citation(r), text: r.body, language: 'source' });
    if (!vector && hits.length === limit) break;
    hits.sort((a, b) => b.score - a.score);
    if (hits.length > limit) hits.pop();
  }
  return mergeLanguages(hits, translated, limit, /[\u0600-\u06ff]/.test(query));
}

// All tool queries use one consistent snapshot, including the grant check.
export function retrieve(db, name, args, vector) {
  return atomic(db, () => {
    const [id, part, seq] = args.passageId?.split(':') ?? [];
    const book = id || args.bookId;
    permitted(db, book);
    const { offset = 0, limit = 50 } = args;
    switch (name) {
      case 'list_books':
        return db
          .prepare(
            'SELECT id AS bookId,title,author,format,total AS sections,done AS indexedSections,pieces AS passages,highlights,summaries,EXISTS(SELECT 1 FROM translation_access WHERE book=books.id) AS translationAccess FROM books WHERE shared=1 ORDER BY title,id LIMIT ? OFFSET ?',
          )
          .all(limit, offset);
      case 'get_chapters':
        return db
          .prepare(
            'SELECT first+1 AS start,max(part)+1 AS end,chapter AS title FROM sections WHERE book=? GROUP BY first ORDER BY first LIMIT ? OFFSET ?',
          )
          .all(book, limit, offset);
      case 'search_books':
      case 'search_chapter':
      case 'search_exact':
        return search(db, args, vector);
      case 'get_summaries':
      case 'get_highlights': {
        const kind = name === 'get_summaries' ? 'summaries' : 'highlights';
        if (!db.prepare('SELECT ' + kind + ' AS allowed FROM books WHERE id=?').get(book)?.allowed)
          throw Error('Private. Enable this permission in Luma.');
        return db
          .prepare(
            'SELECT part+1 AS section,last AS end,substr(body,1,16000) AS text,length(body)>16000 AS truncated FROM extras WHERE book=? AND kind=? ORDER BY part,rowid LIMIT ? OFFSET ?',
          )
          .all(book, kind, limit, offset);
      }
      case 'get_passage':
      case 'get_citation': {
        if (seq === 'fa') {
          return translationCitation(db, args.passageId, args.context).map(({ text, ...hit }) =>
            name === 'get_passage' ? { ...hit, text } : hit,
          );
        }
        const n = Number(seq) - 1,
          context = args.context || 0;
        const rows = db
          .prepare(
            'SELECT ' +
              fields +
              from +
              'WHERE p.book=? AND p.part=? AND p.seq BETWEEN ? AND ? ORDER BY p.seq',
          )
          .all(book, Number(part) - 1, n - context, n + context);
        if (!rows.some((r) => r.seq === n)) throw Error('Passage unavailable.');
        return rows.map((r) => (name === 'get_citation' ? citation(r) : { ...citation(r), text: r.body }));
      }
      default:
        throw Error('Unknown tool');
    }
  });
}
