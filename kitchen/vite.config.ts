import { defineConfig } from 'vite';

export default defineConfig({ base: './', build: { outDir: '../dist-kitchen', emptyOutDir: true, chunkSizeWarningLimit: 1200 } });
