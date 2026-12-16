import { randomUUID } from 'node:crypto';

export function initSummaries(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS summary_jobs (
      id TEXT PRIMARY KEY, book TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL,
      title TEXT NOT NULL, source TEXT, expires INTEGER NOT NULL, text TEXT, updated INTEGER
    );
    CREATE INDEX IF NOT EXISTS summaryJobsByBook ON summary_jobs(book, start, end);
  `);
}

export function summaryRequest(db, book, request) {
  const now = Date.now();
  if (request.action === 'summaryResults') {
    const select = 'SELECT id,start,end,title,text,updated FROM summary_jobs WHERE book=? AND text IS NOT NULL';
    return request.start === undefined ? db.prepare(select).all(book) :
      db.prepare(select + ' AND start=? AND end=?').all(book, request.start, request.end);
  }
  if (request.action === 'summaryStatus') {
    const pending = db.prepare('SELECT id,expires FROM summary_jobs WHERE book=? AND start=? AND end=? AND expires>? AND text IS NULL')
      .get(book, request.start, request.end, now);
    return { enabled: !!db.prepare('SELECT enabled FROM settings').get()?.enabled,
      shared: !!db.prepare('SELECT shared FROM books WHERE id=?').get(book)?.shared, pending };
  }
  if (!db.prepare('SELECT enabled FROM settings').get()?.enabled) throw Error('Enable MCP in Luma first.');
  if (!db.prepare('SELECT shared FROM books WHERE id=?').get(book)?.shared) throw Error('Book unavailable.');
  const { start, end, title, source } = request;
  if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(end) || end <= start ||
      typeof title !== 'string' || title.length > 2048 || !Array.isArray(source) ||
      !source.length || source.length > 1000 ||
      !source.every((chunk) => typeof chunk === 'string' && chunk.length <= 12000) ||
      source.reduce((size, chunk) => size + chunk.length, 0) > 4000000)
    throw Error('Invalid summary request.');
  db.prepare('DELETE FROM summary_jobs WHERE expires<=? AND text IS NULL').run(now);
  const existing = db.prepare('SELECT id,expires FROM summary_jobs WHERE book=? AND start=? AND end=? AND text IS NULL')
    .get(book, start, end);
  if (existing) return existing;
  const id = randomUUID();
  const expires = now + 24 * 60 * 60 * 1000;
  db.prepare('INSERT INTO summary_jobs(id,book,start,end,title,source,expires) VALUES(?,?,?,?,?,?,?)')
    .run(id, book, start, end, title, JSON.stringify(source), expires);
  return { id, expires };
}

export function summaryTool(db, { requestId, offset, text }) {
  const job = db.prepare('SELECT * FROM summary_jobs WHERE id=? AND expires>?').get(requestId, Date.now());
  if (!job) throw Error('Summary request expired or unavailable. Copy a new prompt from Luma.');
  if (!db.prepare('SELECT shared FROM books WHERE id=?').get(job.book)?.shared) throw Error('Book unavailable.');
  if (job.text !== null) {
    if (text === job.text) return { saved: true };
    throw Error('Summary already saved for this request.');
  }
  if (text === undefined) {
    const source = JSON.parse(job.source);
    return { title: job.title, text: source[offset] ?? '', nextOffset: offset + 1 < source.length ? offset + 1 : null };
  }
  db.prepare('UPDATE summary_jobs SET text=?,updated=?,source=NULL WHERE id=?').run(text, Date.now(), requestId);
  return { saved: true };
}
