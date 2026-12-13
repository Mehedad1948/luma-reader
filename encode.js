// E5 uses distinct query/passage prefixes and normalized mean-pooled token vectors.
export async function encode({ tokenizer, session }, text, Tensor) {
  const { ids } = tokenizer.encode(text);
  if (ids.length > 512) ids.splice(511, ids.length - 512);
  const shape = [1, ids.length];
  const feeds = {
    input_ids: new Tensor('int64', BigInt64Array.from(ids, BigInt), shape),
    attention_mask: new Tensor('int64', new BigInt64Array(ids.length).fill(1n), shape),
  };
  if (session.inputNames.includes('token_type_ids'))
    feeds.token_type_ids = new Tensor('int64', new BigInt64Array(ids.length), shape);
  const output = await session.run(feeds);
  const hidden = output[session.outputNames[0]];
  const vector = new Float32Array(hidden.dims.at(-1));
  for (let i = 0; i < hidden.data.length; i++) vector[i % vector.length] += hidden.data[i];
  const norm = Math.hypot(...vector);
  if (!norm) throw Error('Empty embedding');
  return vector.map((v) => v / norm);
}
