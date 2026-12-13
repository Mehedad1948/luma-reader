import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';

const revision = '761b726dd34fb83930e26aab4e9ac3899aa1fa78';
const hashes = {
  'onnx/model_quantized.onnx': 'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193',
  'tokenizer.json': '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39',
  'tokenizer_config.json': 'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b',
};
await mkdir('dist/model', { recursive: true });
for (const [file, hash] of Object.entries(hashes)) {
  const destination = 'dist/model/' + file.split('/').pop();
  const valid = (bytes) => createHash('sha256').update(bytes).digest('hex') === hash;
  if (await readFile(destination).then(valid, () => false)) continue;
  console.log('Preparing multilingual E5:', file);
  const response = await fetch(
    'https://huggingface.co/Xenova/multilingual-e5-small/resolve/' + revision + '/' + file,
  );
  if (!response.ok) throw Error('Model download failed: ' + response.status);
  const data = Buffer.from(await response.arrayBuffer());
  if (!valid(data)) throw Error('Unexpected model digest: ' + file);
  await writeFile(destination + '.tmp', data);
  await rename(destination + '.tmp', destination);
}
