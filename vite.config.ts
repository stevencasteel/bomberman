/** The whole game: the rooms are the front page, and each other mode is a page of its own beside them. One dev server and one build (scripts/build.ts), with the same addresses in both. */
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer, defineConfig, type InlineConfig, type Plugin, type ViteDevServer } from 'vite';

const ROOT = import.meta.dirname;
/** Folder and address are the same word. `classic/` is kept apart on purpose. */
export const MODES = ['night', 'breakfast', 'kitchen'] as const;

/** Some hosts won't hand model files to everyone, so the build carries them as text. See `bytes` in shared/film/studio.ts. */
function models(): Plugin {
  let out = '';
  return {
    name: 'models as text', apply: 'build',
    configResolved(c) { out = resolve(c.root, c.build.outDir, 'kit'); },
    closeBundle() {
      for (const f of readdirSync(out)) if (/\.(glb|hdr)$/.test(f)) { const at = join(out, f); writeFileSync(`${at}.json`, JSON.stringify(readFileSync(at).toString('base64'))); rmSync(at); }
    },
  };
}

export function mode(name: typeof MODES[number]): InlineConfig {
  const film = name !== 'night';
  return {
    configFile: false, root: join(ROOT, name), base: './', cacheDir: join(ROOT, 'node_modules/.vite', name), plugins: film ? [models()] : [], server: { fs: { allow: [ROOT] } },
    // A film's fonts go inside its stylesheet; pictures and models stay beside the page.
    build: { outDir: join(ROOT, 'dist', name), emptyOutDir: true, ...(film && { chunkSizeWarningLimit: 1200, assetsInlineLimit: (file: string) => file.endsWith('.woff2') }) },
  };
}

/** In development, serve every mode from the rooms' own server, at the address it has once built. */
function doors(): Plugin {
  return {
    name: 'doors', apply: 'serve',
    async configureServer(server) {
      const inside: ViteDevServer[] = [], http = server.httpServer; if (!http) return;
      for (const name of MODES) {
        const c = mode(name), at = `/${name}/`, child = await createServer({ ...c, base: at, server: { ...c.server, middlewareMode: true, hmr: { server: http as never } } });
        inside.push(child);
        server.middlewares.use((q, r, next) => {
          if (q.url === `/${name}`) { r.writeHead(302, { location: at }); r.end(); } else if (q.url?.startsWith(at)) child.middlewares(q, r, next); else next();
        });
      }
      http.once('close', () => { for (const s of inside) void s.close(); });
    },
  };
}

export default defineConfig({ root: join(ROOT, 'rooms'), base: './', cacheDir: join(ROOT, 'node_modules/.vite/rooms'), plugins: [doors()], server: { fs: { allow: [ROOT] } }, build: { outDir: join(ROOT, 'dist'), emptyOutDir: true } });
