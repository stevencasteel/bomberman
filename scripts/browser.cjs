/* What every script that looks at the built game shares: a server for dist/, a browser, and a list of what went wrong. */
const http = require('http'), fs = require('fs'), path = require('path'); const { chromium } = require('playwright');
/** Another build to look at, for telling two apart: BUILD=/somewhere/dist. */
const DIST = path.resolve(process.env.BUILD || path.join(__dirname, '..', 'dist'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };
/** Draw 3D without a graphics card. */
const SOFTWARE = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

/** A size from the environment, as in SIZE=640x400. */
const size = (or = '1280x800') => { const [width, height] = (process.env.SIZE || or).split('x').map(Number); return { width, height }; };
/** A folder to put things in, made if need be. */
const folder = (at = 'shots') => { const to = path.resolve(at); fs.mkdirSync(to, { recursive: true }); return to; };

/**
 * Serves one mode of the build ('' for the rooms, and everything under them) and runs `job` with a way to open pages.
 * Page errors, console errors and anything `job` throws all end in exit code 1.
 */
async function visit(mode, { film = false, headers = {} } = {}, job) {
  const root = path.join(DIST, mode), errors = [];
  if (!fs.existsSync(path.join(root, 'index.html'))) { console.error(`Nothing built in ${root}. Run npm run build first.`); process.exit(2); }
  const server = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (f !== root && !f.startsWith(root + path.sep)) { r.writeHead(404); return r.end(); }
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', ...headers }); r.end(d); });
  });
  await new Promise(k => server.listen(0, '127.0.0.1', k));
  const url = `http://127.0.0.1:${server.address().port}/`, browsers = [];
  const launch = async () => { const b = await chromium.launch({ args: film ? SOFTWARE : [] }); browsers.push(b); return b; };
  const browser = await launch();
  /** Open a page. `name` goes in front of anything it complains about. */
  const open = async (at = '', options = {}, { name = mode || 'rooms', from = browser } = {}) => {
    const page = await (await from.newContext(options)).newPage(); page.setDefaultTimeout(110000);
    page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error' || /THREE|shader/i.test(m.text())) errors.push(`${name}: ${m.text().slice(0, 1500)}`); });
    page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) errors.push(`${name}: ${r.status()} ${r.url()}`); });
    await page.goto(/^https?:/.test(at) ? at : url + at); return page;
  };
  try { await job({ open, launch, url, errors }); } catch (e) { errors.push(String(e?.stack ?? e).slice(0, 1500)); }
  for (const b of browsers) await b.close(); server.close();
  if (errors.length) { console.error([...new Set(errors)].join('\n')); process.exit(1); }
}

/** Take a set of named captures, a few at a time, or only those whose names contain one of `only`. */
async function each(scenes, only, shoot, together = 1) {
  const names = Object.keys(scenes).filter(n => !only.length || only.some(o => n.includes(o)));
  for (let i = 0; i < names.length; i += together) await Promise.all(names.slice(i, i + together).map(n => shoot(n, scenes[n])));
}

module.exports = { visit, each, size, folder };
