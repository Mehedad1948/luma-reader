import { encode } from './encode.js';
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

const ready = load();
self.onmessage = async ({ data }) => {
  try {
    const model = await ready;
    const vectors = [];
    for (const text of data) vectors.push(await encode(model, text, Tensor));
    self.postMessage({ vectors });
  } catch (error) {
    console.error('Local search initialization or inference failed', error.message);
    self.postMessage({ error: true });
  }
};
