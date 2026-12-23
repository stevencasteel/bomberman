/** What the game is made of. One dev server and one build use this list, so an address is the same in both. */
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer, type Plugin, type UserConfig, type ViteDevServer } from 'vite';

const ROOT = import.meta.dirname;
/** Address, and the folder it lives in. The rooms are the root page; `classic/` is kept apart on purpose. */
export const MODES = { night: 'arena', breakfast: 'trays', kitchen: 'kitchen' } as const;
export type ModeName = keyof typeof MODES;

/** Some hosts won't hand model files to everyone, so the build carries them as text. See `bytes` in each stage.ts. */
function models(): Plugin {
  let kit = '';
  return {
    name: 'models as text', apply: 'build',
    configResolved(c) { kit = resolve(c.root, c.build.outDir, 'kit'); },
    closeBundle() {
      for (const f of readdirSync(kit)) if (/\.(glb|hdr)$/.test(f)) { const at = join(kit, f); writeFileSync(`${at}.json`, JSON.stringify(readFileSync(at).toString('base64'))); rmSync(at); }
    },
  };
}

export function mode(name: ModeName): UserConfig {
  const dir = MODES[name], drawn = name === 'night';
  return {
    root: join(ROOT, dir), base: './', cacheDir: join(ROOT, 'node_modules/.vite', name), plugins: drawn ? [] : [models()], server: { fs: { allow: [ROOT] } },
    // Fonts go inside the stylesheet; pictures and models stay beside the page.
    build: { outDir: join(ROOT, 'dist', name), emptyOutDir: true, ...(drawn ? {} : { chunkSizeWarningLimit: 1200, assetsInlineLimit: (file: string) => file.endsWith('.woff2') }) },
  };
}

/** In development, serve every mode from the rooms' own server, at the address it has once built. */
export function doors(): Plugin {
  return {
    name: 'doors', apply: 'serve',
    async configureServer(server) {
      const inside: ViteDevServer[] = [], http = server.httpServer; if (!http) return;
      for (const name of Object.keys(MODES) as ModeName[]) {
        const c = mode(name), at = `/${name}/`, child = await createServer({ ...c, configFile: false, base: at, server: { ...c.server, middlewareMode: true, hmr: { server: http as never } } });
        inside.push(child);
        server.middlewares.use((q, r, next) => {
          if (q.url === `/${name}`) { r.writeHead(302, { location: at }); r.end(); } else if (q.url?.startsWith(at)) child.middlewares(q, r, next); else next();
        });
      }
      http.once('close', () => { for (const s of inside) void s.close(); });
    },
  };
}
