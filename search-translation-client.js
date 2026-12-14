import { searchLanguage } from './translation-search.js';

export { searchLanguage };
export async function searchIndex(request) {
  const reply = await window.luma.index(request);
  if (!reply || reply.error) throw Error(reply?.error || 'خواندن نمایه ممکن نشد.');
  return reply.value;
}

// Limit work per batch and check cancellation before persisting each completed unit.
export async function prepareTranslationVectors(scope, embed, cancelled, notify = () => {}) {
  let done = 0;
  while (!cancelled()) {
    const item = await searchIndex({ action: 'pendingTranslation', ...scope });
    if (!item || cancelled()) return;
    const vectors = [];
    for (let i = 0; i < item.chunks.length; i += 4) {
      if (cancelled()) return;
      vectors.push(...(await embed(item.chunks.slice(i, i + 4).map((chunk) => 'passage: ' + chunk.text))));
    }
    if (cancelled()) return;
    const { bookId, part, unitId, revision } = item;
    if (
      await searchIndex({ action: 'putTranslationVectors', id: bookId, part, unitId, revision, vectors })
    ) {
      notify(++done);
    }
  }
}
