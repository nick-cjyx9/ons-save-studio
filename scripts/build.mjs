// Build a single, double-clickable HTML file: dist/index.html
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = await build({
  entryPoints: [path.join(root, 'app/app.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  target: ['chrome100'],
  write: false,
  logLevel: 'warning',
});
const js = out.outputFiles[0].text;
const css = fs.readFileSync(path.join(root, 'app/style.css'), 'utf8');
let html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
html = html.replace(/<link rel="stylesheet" href="\.\/style\.css"\s*\/?>/, `<style>\n${css}\n</style>`);
html = html.replace(/<script type="module" src="\.\/app\.js"><\/script>/, `<script>\n${js}\n</script>`);
html = html.replace('<title>ONS 剧本树 · 存档工坊</title>', '<title>ONS 剧本树 · 存档工坊</title>\n    <meta name="generator" content="ons-save-studio single-file build" />');
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const target = path.join(root, 'dist/index.html');
fs.writeFileSync(target, html);
console.log('built', target, (html.length / 1024).toFixed(1) + ' KB');
