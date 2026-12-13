import { build } from 'esbuild';
import { cp, readFile, writeFile } from 'node:fs/promises';
import './model.mjs';
import { samples } from './samples.mjs';

await build({
  entryPoints: ['app.js'],
  bundle: true,
  format: 'esm',
  outfile: 'dist/app.js',
  target: 'chrome135',
});
await build({
  entryPoints: ['embedding.js'],
  bundle: true,
  format: 'esm',
  outfile: 'dist/embedding.js',
  target: 'chrome135',
});
for (const ext of ['wasm', 'mjs']) {
  const file = 'ort-wasm-simd-threaded.' + ext;
  await cp('node_modules/onnxruntime-web/dist/' + file, 'dist/' + file);
}
for (const path of ['index.html', 'style.css', 'icon.png', 'LICENSE']) await cp(path, 'dist/' + path);
const pdf = 'node_modules/pdfjs-dist/';
await cp(pdf + 'build/pdf.worker.min.mjs', 'dist/pdf.worker.min.mjs');
for (const dir of ['standard_fonts', 'cmaps', 'wasm'])
  await cp(pdf + dir, 'dist/' + dir, { recursive: true });
for (const range of ['arabic', 'latin']) {
  await cp(
    'node_modules/@fontsource-variable/vazirmatn/files/vazirmatn-' + range + '-wght-normal.woff2',
    'dist/' + range + '.woff2',
  );
}
let licenses =
  'Multilingual E5 small (MIT) — intfloat, ONNX conversion by Xenova\nhttps://huggingface.co/Xenova/multilingual-e5-small\n\n';
const mit = await readFile('LICENSE', 'utf8');
licenses +=
  'ONNX Runtime Web and Common\n' + mit.replace('2026 Luma contributors', 'Microsoft Corporation') + '\n\n';
for (const name of [
  'markdown-it',
  'entities',
  'mdurl',
  'punycode.js',
  'uc.micro',
  'linkify-it',
  '@huggingface/tokenizers',
  'pdfjs-dist',
  'lucide',
  'jszip',
  'idb',
  '@fontsource-variable/vazirmatn',
  'pako',
  'lie',
  'immediate',
  'setimmediate',
  'readable-stream',
]) {
  const dir = 'node_modules/' + name + '/';
  for (const file of ['LICENSE', 'LICENSE.md', 'LICENSE.markdown', 'LICENSE.txt', 'LICENSE-MIT.txt']) {
    const license = await readFile(dir + file, 'utf8').catch(() => null);
    if (license) {
      licenses += name + '\n' + license + '\n\n';
      break;
    }
  }
}
await writeFile('dist/NOTICES.txt', licenses);
await samples();
