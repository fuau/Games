import { defineConfig } from 'vite';
import path from 'path';

export default defineConfig({
  root: path.resolve('client'),
  publicDir: false,
  build: {
    outDir: path.resolve('dist'),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/ws': {
        target: 'ws://localhost:3000',
        ws: true,
      },
      '/api': {
        target: 'http://localhost:3000',
      },
    },
  },
  resolve: {
    alias: {
      '@shared': path.resolve('shared'),
    },
  },
});
