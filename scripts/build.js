import { mkdir, copyFile, cp, readdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir('dist/assets', { recursive: true });
await writeFile('dist/favicon.ico', '');
await mkdir('dist/pdfjs/build', { recursive: true });
for (const file of await readdir('public')) {
  if (/^[a-z-]+\.(js|css)$/.test(file) && file !== 'direct-upload.js') {
    await copyFile('public/' + file, 'dist/assets/' + file);
  }
}
await build({
  entryPoints: ['public/direct-upload.js'], outfile: 'dist/assets/direct-upload.js',
  bundle: true, platform: 'browser', format: 'esm', minify: true, target: 'es2022',
});
const index = await readFile('public/index.html', 'utf8');
await writeFile('dist/index.html', index.replace('<head>', '<head>\n  <meta name="private-upload" content="1">'));
await copyFile('public/reader.html', 'dist/reader.html');
for (const name of ['build/pdf.mjs', 'build/pdf.worker.mjs', 'cmaps', 'standard_fonts', 'wasm', 'LICENSE']) {
  await cp('node_modules/pdfjs-dist/' + name, 'dist/pdfjs/' + name, { recursive: true });
}
