import { normalize, passages, similarity } from './passages.js';

const vectorLength = 384;
const stride = vectorLength * Float32Array.BYTES_PER_ELEMENT;

export function initTranslationSearch(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS translation_vectors_e5 (
      book TEXT, part INTEGER, uid TEXT, revision INTEGER, vectors BLOB NOT NULL,
      PRIMARY KEY(book,part,uid),
      FOREIGN KEY(book,part,uid) REFERENCES translation_units(book,part,uid) ON DELETE CASCADE
    ) WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS invalidate_translation_vectors_e5
      AFTER UPDATE OF revision ON translation_units WHEN old.revision <> new.revision
      BEGIN
        DELETE FROM translation_vectors_e5 WHERE book=old.book AND part=old.part AND uid=old.uid;
      END;
  `);
}

export const hasPersian = (query) => /[\u0621-\u063a\u0641-\u064a\u0671-\u06d3]/.test(query);
export function searchLanguage(language, query) {
  if (language === 'fa' || language === 'source' || language === 'both') return language;
  return hasPersian(query) ? 'both' : 'source';
}

const joined = `
 FROM translation_units u
 JOIN translation_pages s ON s.book=u.book AND s.part=u.part
 LEFT JOIN books b ON b.id=u.book
 LEFT JOIN translation_vectors_e5 v ON v.book=u.book AND v.part=u.part AND v.uid=u.uid AND v.revision=u.revision
 `;
const cols =
  'u.book,u.part,u.seq,u.uid,u.source,u.fa,u.revision,s.label,s.chapter,s.first,b.title,b.author,b.format';

function filters(db, scope, shared, indexedOnly) {
  const conditions = ['u.fa IS NOT NULL'];
  const args = [];
  if (shared) {
    conditions.push('b.shared=1');
    conditions.push('EXISTS(SELECT 1 FROM translation_access a WHERE a.book=u.book)');
    conditions.push('(SELECT enabled FROM settings WHERE id=1)=1');
  } else if (indexedOnly) conditions.push('b.id IS NOT NULL');
  if (scope.bookId) {
    conditions.push('u.book=?');
    args.push(scope.bookId);
  }
  if (scope.section) {
    conditions.push('s.first=(SELECT first FROM translation_pages WHERE book=? AND part=?)');
    args.push(scope.bookId, scope.section - 1);
  }
  if (scope.start !== undefined && scope.end !== undefined) {
    conditions.push('u.part>=? AND u.part<?');
    args.push(scope.start, scope.end);
  }
  return { where: conditions.join(' AND '), args };
}

export function pendingTranslation(db, scope, shared = false) {
  const { where, args } = filters(db, scope, shared, scope.indexedOnly);
  const row = db
    .prepare(
      'SELECT u.book,u.part,u.uid,u.revision,u.fa' +
        joined +
        'WHERE ' +
        where +
        ' AND v.uid IS NULL ORDER BY u.book,u.part,u.seq LIMIT 1',
    )
    .get(...args);
  return (
    row && {
      bookId: row.book,
      part: row.part,
      unitId: row.uid,
      revision: row.revision,
      chunks: passages(row.fa),
    }
  );
}

export function putTranslationVectors(db, { bookId, part, unitId, revision, vectors }, shared = false) {
  if (
    !/^[a-f0-9]{64}$/.test(bookId) ||
    !/^[a-f0-9]{32}$/.test(unitId) ||
    !Number.isSafeInteger(part) ||
    part < 0 ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !Array.isArray(vectors) ||
    vectors.length > 100 ||
    vectors.some(
      (v) => !(v instanceof Float32Array) || v.length !== vectorLength || !v.every(Number.isFinite),
    )
  )
    throw Error('Invalid translation vectors.');
  const { where, args } = filters(db, { bookId, start: part, end: part + 1 }, shared, false);
  const unit = db
    .prepare('SELECT u.fa' + joined + 'WHERE ' + where + ' AND u.uid=? AND u.revision=?')
    .get(...args, unitId, revision);
  if (!unit) return false;
  if (passages(unit.fa).length !== vectors.length) throw Error('Incomplete translation vectors.');
  const packed = new Float32Array(vectors.length * vectorLength);
  vectors.forEach((v, i) => packed.set(v, i * vectorLength));
  db.prepare('INSERT OR REPLACE INTO translation_vectors_e5 VALUES(?,?,?,?,?)').run(
    bookId,
    part,
    unitId,
    revision,
    packed,
  );
  return true;
}

function result(row, chunk, index) {
  return {
    bookId: row.book,
    title: row.title,
    author: row.author,
    format: row.format,
    section: row.part + 1,
    chapter: row.chapter,
    chapterStart: row.first + 1,
    ...(row.format === 'PDF' ? { page: row.part + 1 } : {}),
    passage: row.seq + 1,
    offset: chunk.offset,
    unitId: row.uid,
    revision: row.revision,
    passageId: [row.book, row.part + 1, 'fa', row.uid, row.revision, index + 1].join(':'),
    language: 'fa',
    text: chunk.text,
  };
}

function unpack(blob, index) {
  const offset = index * stride;
  if (!blob || offset + stride > blob.byteLength) return null;
  // SQLite returns Uint8Array. Copy only if the underlying view is unaligned.
  const absolute = blob.byteOffset + offset;
  if (absolute % Float32Array.BYTES_PER_ELEMENT === 0)
    return new Float32Array(blob.buffer, absolute, vectorLength);
  return new Float32Array(blob.slice(offset, offset + stride).buffer);
}

export function translatedResults(db, scope, vector, shared = false, lexicalBoost = () => 0) {
  const needle = normalize(scope.query);
  if (!needle) return [];
  const { where, args } = filters(db, scope, shared, scope.indexedOnly);
  const hits = [];
  const limit = scope.limit || 12;
  const rows = db
    .prepare(
      'SELECT ' +
        cols +
        (vector ? ',v.vectors' : '') +
        joined +
        'WHERE ' +
        where +
        ' ORDER BY u.book,u.part,u.seq',
    )
    .iterate(...args);
  for (const row of rows) {
    let best;
    const chunks = passages(row.fa);
    const boost = hasPersian(scope.query) ? 0.035 : 0;
    for (const [index, chunk] of chunks.entries()) {
      const folded = normalize(chunk.text);
      const cached = vector ? unpack(row.vectors, index) : null;
      if (!cached && !folded.includes(needle)) continue;
      const score = cached ? similarity(vector, cached) + lexicalBoost(folded) + boost : 1;
      if (!best || score > best.score)
        best = { ...result(row, chunk, index), score, sourceHint: normalize(row.source).slice(0, 100) };
      if (!vector) break;
    }
    if (!best) continue;
    hits.push(best);
    if (!vector && hits.length >= limit) break;
    if (vector) {
      hits.sort((a, b) => b.score - a.score);
      if (hits.length > limit) hits.pop();
    }
  }
  return hits;
}

export function translationCitation(db, passageId, context = 0) {
  const [bookId, section, , uid, revision, piece] = passageId.split(':');
  const scope = { bookId, start: Number(section) - 1, end: Number(section) };
  const { where, args } = filters(db, scope, true, false);
  const row = db
    .prepare('SELECT ' + cols + joined + 'WHERE ' + where + ' AND u.uid=? AND u.revision=?')
    .get(...args, uid, Number(revision));
  if (!row) throw Error('Passage unavailable.');
  const chunks = passages(row.fa);
  const index = Number(piece) - 1;
  if (!chunks[index]) throw Error('Passage unavailable.');
  const start = Math.max(0, index - context);
  return chunks.slice(start, index + context + 1).map((chunk, i) => result(row, chunk, start + i));
}

export function mergeLanguages(original, translated, limit, preferPersian) {
  const source = original.filter(
    (hit) =>
      !translated.some(
        (fa) =>
          fa.bookId === hit.bookId &&
          fa.section === hit.section &&
          fa.score >= hit.score - (preferPersian ? 0.02 : 0) &&
          fa.sourceHint.length >= 24 &&
          normalize(hit.text).includes(fa.sourceHint),
      ),
  );
  const combined = preferPersian ? [...translated, ...source] : [...source, ...translated];
  return combined
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score, sourceHint, ...hit }) => hit);
}
