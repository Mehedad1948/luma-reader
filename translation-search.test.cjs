const assert = require('node:assert/strict');
const test = require('node:test');

test('Persian retrieval keeps the current revision, scope and sharing permissions', async () => {
  const { openIndex, retrieve, search, atomic } = await import('./catalog.js');
  const { translationRequest, writeTranslations } = await import('./translation-store.js');
  const { pendingTranslation, putTranslationVectors, translatedResults } =
    await import('./translation-search.js');
  const db = openIndex(':memory:');
  const bookId = 'a'.repeat(64);
  const scope = { bookId, language: 'fa', query: 'آتلانتیس' };
  try {
    db.prepare('INSERT INTO books(id,title,author,format,total,shared) VALUES(?,?,?,?,?,1)').run(
      bookId,
      'Book',
      '',
      'EPUB',
      2,
    );
    db.exec('UPDATE settings SET enabled=1');
    for (let part = 0; part < 2; part++) {
      const label = 'Chapter ' + (part + 1);
      const texts = [part ? 'The stars above the mysterious island.' : 'دریانوردی در روزگار باستان'];
      translationRequest(db, bookId, { op: 'register', part, label, chapter: label, first: part, texts });
      const [unit] = translationRequest(db, bookId, { op: 'read', part });
      atomic(
        db,
        () =>
          writeTranslations(
            db,
            bookId,
            part,
            [
              {
                unitId: unit.unitId,
                revision: 0,
                translation: part ? 'پیشرفت دریانوردی' : 'افسانهٔ آتلانتیس و جزیرهٔ گمشده',
              },
            ],
            'MCP',
          ),
        true,
      );
    }
    db.prepare('INSERT INTO sections VALUES(?,?,?,?,?)').run(bookId, 0, 'Chapter 1', 'Chapter 1', 0);
    const originalVector = new Float32Array(384);
    originalVector[0] = 0.79;
    db.prepare('INSERT INTO passages VALUES(?,?,?,?,?,?,?)').run(
      bookId,
      0,
      0,
      0,
      'دریانوردی در روزگار باستان',
      'دریانوردی در روزگار باستان',
      originalVector,
    );
    const [exact] = search(db, scope, undefined, false);
    assert.equal(exact.section, 1);
    assert.equal(exact.language, 'fa');
    assert.equal(search(db, { ...scope, section: 2 }, undefined, false).length, 0);
    assert.equal(translatedResults(db, { ...scope, start: 1, end: 2 }).length, 0);
    assert.equal(search(db, scope).length, 0);
    assert.equal(pendingTranslation(db, scope, true), undefined);
    assert.throws(() => retrieve(db, 'get_passage', { passageId: exact.passageId }), /unavailable/);
    db.prepare('INSERT INTO translation_access VALUES(?)').run(bookId);
    assert.equal(retrieve(db, 'get_passage', { passageId: exact.passageId })[0].text, exact.text);
    const vector = new Float32Array(384);
    vector[0] = 1;
    const orthogonal = new Float32Array(384);
    orthogonal[0] = 0.95;
    orthogonal[1] = Math.sqrt(1 - 0.95 ** 2);
    const job = pendingTranslation(db, scope, true);
    assert(putTranslationVectors(db, { ...job, vectors: [vector] }, true));
    assert(
      putTranslationVectors(db, { ...pendingTranslation(db, scope, true), vectors: [orthogonal] }, true),
    );
    assert.equal(pendingTranslation(db, scope, true), undefined);
    assert.equal(search(db, { bookId, query: 'باستان', language: 'both' }, vector)[0].language, 'source');
    assert.equal(
      search(db, { ...scope, query: 'داستان یک سرزمین ناپدید شده' }, vector)[0].unitId,
      exact.unitId,
    );
    atomic(
      db,
      () =>
        writeTranslations(
          db,
          bookId,
          0,
          [{ unitId: exact.unitId, revision: 1, translation: 'روایت جزیرهٔ گمشده' }],
          'manual',
        ),
      true,
    );
    assert.equal(pendingTranslation(db, scope, true).revision, 2);
    assert(!putTranslationVectors(db, { ...job, vectors: [vector] }, true));
    assert.equal(search(db, scope).length, 0);
    assert.throws(() => retrieve(db, 'get_passage', { passageId: exact.passageId }), /unavailable/);
    assert.equal(search(db, { ...scope, query: 'جزیرهٔ گمشده' })[0].revision, 2);
    db.exec('DELETE FROM translation_access');
    assert.equal(search(db, { ...scope, query: 'جزیرهٔ گمشده' }).length, 0);
    assert.equal(search(db, { ...scope, query: 'جزیرهٔ گمشده' }, undefined, false).length, 1);
  } finally {
    db.close();
  }
});
