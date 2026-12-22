#!/usr/bin/env node
/* Folds a built game into one self-contained HTML file: node scripts/single.cjs <distDir> <out.html> [search description] */
const fs = require('fs'), path = require('path');
const [dist, out, about] = process.argv.slice(2);
let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const read = f => fs.readFileSync(path.join(dist, f), 'utf8');
html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/g, (_, f) => `<style>${read(f)}</style>`);
let js = '';
html = html.replace(/<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/g, (_, f) => { js += read(f); return ''; });
html = html.replace(/<meta property="og:image"[^>]*>\n?/, '');
if (about) html = html.replace('</title>', () => `</title>\n<meta name="claude:search" content="${about}">`);
html = html.replace('</body>', () => `<script type="module">${js.replace(/<\/script/g, '<\\/script')}</script>\n</body>`);
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, html);
console.log(out, fs.statSync(out).size);
