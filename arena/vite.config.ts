import { defineConfig } from 'vite';

export default defineConfig({ base: './', build: { outDir: '../dist-arena', emptyOutDir: true }, server: { fs: { allow: ['..'] } } });
