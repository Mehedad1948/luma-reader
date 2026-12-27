import { build } from 'esbuild';
import { cp, readFile, writeFile } from 'node:fs/promises';
import './model.mjs';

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
for (const path of ['index.html', 'style.css', 'Luma-Transparent.svg', 'icon.svg', 'icon.png', 'great-wave.jpg', 'LICENSE'])
  await cp(path, 'dist/' + path);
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
licenses +=
  'The Great Wave off Kanagawa (public domain) — Katsushika Hokusai\nhttps://commons.wikimedia.org/wiki/File:Hokusai-_Kanagawa.jpg\n\n';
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
  '@solar-icons/js',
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
licenses += '@solar-icons/js third-party notices\n' + await readFile('node_modules/@solar-icons/js/LICENSE-THIRD-PARTY', 'utf8') + '\n\n';
await writeFile('dist/NOTICES.txt', licenses);
for (const file of ['The-Prophet.epub', 'Nic-dwa-razy.pdf']) await cp(file, 'dist/' + file);
const { version } = JSON.parse(await readFile('package.json', 'utf8'));
await build({
  entryPoints: ['bridge.js', 'index-worker.js', 'server.js'],
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  bundle: true,
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  define: { LUMA_VERSION: JSON.stringify(version) },
  metafile: true,
}).then(async ({ metafile }) => {
  const packages = new Set(
    Object.keys(metafile.inputs)
      .filter((path) => path.includes('node_modules/'))
      .map((path) => path.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)[0]),
  );
  const notices = [];
  for (const name of packages) {
    for (const file of [
      'LICENSE',
      'LICENSE.md',
      'LICENSE.txt',
      'LICENSE-MIT',
      'LICENSE-MIT.txt',
      'License',
    ]) {
      const license = await readFile(name + '/' + file, 'utf8').catch(() => null);
      if (license) {
        notices.push(name + '\n' + license);
        break;
      }
    }
  }
  await writeFile('dist/MCP-NOTICES.txt', notices.join('\n\n'));
});
