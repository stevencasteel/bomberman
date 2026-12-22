import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

const OUT = process.env.OUT ?? 'dist-trays';
/** Some hosts won't hand model files to everyone, so the build carries them as text. See `bytes` in src/stage.ts. */
const pack: Plugin = {
  name: 'models as text', apply: 'build',
  closeBundle() {
    const kit = new URL(`../${OUT}/kit/`, import.meta.url);
    for (const f of readdirSync(kit)) if (/\.(glb|hdr)$/.test(f)) { writeFileSync(new URL(`${f}.json`, kit), JSON.stringify(readFileSync(new URL(f, kit)).toString('base64'))); rmSync(new URL(f, kit)); }
  },
};

// Fonts go inside the stylesheet; pictures and models stay beside the page.
export default defineConfig({ base: './', plugins: [pack], build: { outDir: `../${OUT}`, emptyOutDir: true, chunkSizeWarningLimit: 1200, assetsInlineLimit: file => file.endsWith('.woff2') } });
