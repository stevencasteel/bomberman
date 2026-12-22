import { defineConfig } from 'vite';

// Fonts go inside the stylesheet; pictures and models stay beside the page.
export default defineConfig({ base: './', build: { outDir: '../dist-kitchen', emptyOutDir: true, chunkSizeWarningLimit: 1200, assetsInlineLimit: file => file.endsWith('.woff2') } });
