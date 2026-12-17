import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

/** Flange design page build target; the joint FEA worker is emitted as an ES module chunk. */
export default defineConfig({
  base: '/Advanced_Analysis/',
  plugins: [],
  worker: { format: 'es' },
  build: {
    outDir: 'dist-flange',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        flange: fileURLToPath(new URL('./flange.html', import.meta.url)),
      },
    },
  },
});
