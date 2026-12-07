import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {resolve} from 'node:path';

const rootDir = resolve(import.meta.dirname);

export default defineConfig({
  root: resolve(rootDir, 'apps/web'),
  plugins: [react()],
  resolve: {
    alias: {
      '@vyaj/finance': resolve(rootDir, 'packages/financial-core/src'),
      '@vyaj/data': resolve(rootDir, 'packages/data/src'),
      '@vyaj/security': resolve(rootDir, 'packages/security/src'),
      '@vyaj/backup': resolve(rootDir, 'packages/backup/src'),
      '@vyaj/sync': resolve(rootDir, 'packages/sync/src')
    }
  },
  server: {
    fs: {
      allow: [rootDir]
    }
  },
  build: {
    outDir: resolve(rootDir, 'dist/web'),
    emptyOutDir: true,
    target: 'es2022'
  }
});
