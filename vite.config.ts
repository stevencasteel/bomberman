import { defineConfig } from 'vite';
import { doors } from './vite.modes.ts';

export default defineConfig({ base: './', plugins: [doors()] });
