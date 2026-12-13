import { build } from 'esbuild';
import { cp, readFile, writeFile } from 'node:fs/promises';
import { samples } from './samples.mjs';

await build({
  entryPoints: ['app.js'],
  bundle: true,
  format: 'esm',
  outfile: 'dist/app.js',
  target: 'chrome135',
});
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
let licenses = '';
for (const name of [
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
