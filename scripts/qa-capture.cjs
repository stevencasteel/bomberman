#!/usr/bin/env node
/*
 * Deterministic headless capture: serves dist/, opens it with ?qa=1, runs every QA scenario,
 * and writes numbered full-viewport PNGs plus telemetry.json.
 *
 *   npm run build && node scripts/qa-capture.cjs [outDir]
 *
 * Exits non-zero on any console error, page error, failed request or broken invariant.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(process.env.QA_DIST || path.join(__dirname, '..', 'dist'));
const outDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'qa-output'));
const viewport = { width: 1280, height: 800 };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

function serve() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(root, url === '/' ? 'index.html' : url);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

(async () => {
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error('dist/ missing: run npm run build first');
  fs.mkdirSync(outDir, { recursive: true });
  for (const f of fs.readdirSync(outDir)) if (/^\d\d_.*\.png$|^telemetry\.json$/.test(f)) fs.unlinkSync(path.join(outDir, f));
  const server = await serve();
  const port = server.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const consoleErrors = [], pageErrors = [], failedRequests = [], warnings = [];
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); else if (m.type() === 'warning') warnings.push(m.text()); });
  page.on('pageerror', e => pageErrors.push(String(e && e.message || e)));
  page.on('requestfailed', r => failedRequests.push(`${r.url()} ${r.failure() && r.failure().errorText}`));
  page.on('response', r => { if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`); });

  const started = Date.now();
  await page.goto(`http://127.0.0.1:${port}/?qa=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.qa === 'ready', null, { timeout: 15000 });
  const names = await page.evaluate(() => window.__qa.scenarios);
  const shots = [];
  for (const name of names) {
    const t0 = Date.now();
    const data = await page.evaluate(n => window.__qa.run(n), name);
    // Let the rAF loop present the frozen frame twice before the capture.
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const file = `${name}.png`;
    await page.screenshot({ path: path.join(outDir, file) });
    shots.push({ file, captureMs: Date.now() - t0, ...data });
    process.stdout.write(`captured ${file}\n`);
  }
  const inPageErrors = await page.evaluate(() => window.__qa.errors.slice());
  await browser.close();
  server.close();

  const bundle = fs.readdirSync(path.join(root, 'assets')).map(f => ({ file: f, bytes: fs.statSync(path.join(root, 'assets', f)).size }));
  const brokenInvariants = shots.flatMap(s => s.invariants.filter(i => !i.ok).map(i => `${s.scenario}: ${i.name}`));
  const report = {
    generatedAt: new Date().toISOString(),
    viewport,
    url: '/?qa=1 (production build)',
    totalCaptureMs: Date.now() - started,
    consoleErrors: [...new Set([...consoleErrors, ...inPageErrors.filter(e => !e.startsWith('pageerror'))])],
    pageErrors: [...new Set([...pageErrors, ...inPageErrors.filter(e => e.startsWith('pageerror'))])],
    failedRequests,
    consoleWarnings: warnings,
    brokenInvariants,
    bundle,
    shots,
  };
  fs.writeFileSync(path.join(outDir, 'telemetry.json'), JSON.stringify(report, null, 2));
  const bad = report.consoleErrors.length + report.pageErrors.length + failedRequests.length + brokenInvariants.length;
  console.log(`telemetry: ${report.consoleErrors.length} console errors, ${report.pageErrors.length} page errors, ${failedRequests.length} failed requests, ${brokenInvariants.length} broken invariants -> ${outDir}`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
