import { Tokenizer } from '@huggingface/tokenizers';
import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm';

const asset = (path) => new URL(path, self.location.href).href;
env.wasm.numThreads = 1;
env.wasm.wasmPaths = {
  mjs: asset('ort-wasm-simd-threaded.mjs'),
  wasm: asset('ort-wasm-simd-threaded.wasm'),
};
async function load() {
  const [vocabulary, config, model] = await Promise.all([
    fetch(asset('model/tokenizer.json')).then((r) => r.json()),
    fetch(asset('model/tokenizer_config.json')).then((r) => r.json()),
    fetch(asset('model/model_quantized.onnx')).then((r) => r.arrayBuffer()),
  ]);
  const tokenizer = new Tokenizer(vocabulary, config);
  const session = await InferenceSession.create(model, { executionProviders: ['wasm'] });
  return { tokenizer, session };
}

// E5 uses distinct query/passage prefixes and normalized mean-pooled token vectors.
async function encode({ tokenizer, session }, text) {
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
const ready = load();
self.onmessage = async ({ data }) => {
  try {
    const model = await ready;
    const vectors = [];
    for (const text of data) vectors.push(await encode(model, text));
    self.postMessage({ vectors });
  } catch (error) {
    console.error('Local search initialization or inference failed', error.message);
    self.postMessage({ error: true });
  }
};
