#!/usr/bin/env node
/* Runs npm scripts side by side and prints each one's output whole. node scripts/together.cjs test:rooms test:night ; exits 1 if any fail. */
const { spawn } = require('child_process');
Promise.all(process.argv.slice(2).map(name => new Promise(done => {
  const from = Date.now(), p = spawn('npm', ['run', '--silent', name], { shell: process.platform === 'win32' }); let text = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', d => { text += d; });
  p.on('error', e => { text += e; done(false); });
  p.on('close', code => { console.log(`== ${name}: ${code === 0 ? 'ok' : 'FAILED'} (${((Date.now() - from) / 1000).toFixed(1)} s)\n${text}`); done(code === 0); });
}))).then(all => process.exit(all.every(Boolean) ? 0 : 1));
