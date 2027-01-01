import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const local = (path: string) => fileURLToPath(new URL(path,import.meta.url));

export default defineConfig({
  publicDir: 'web/public',
  build: { sourcemap: false, target: 'es2022' },
  server: {
    host: '127.0.0.1', port: 4179, strictPort: true,
    fs: {
      strict: true,
      allow: [local('./index.html'),local('./web'),local('./shared/print-cost.mjs'),local('./node_modules')],
      deny: ['.env','.env.*','*.{crt,pem}','**/.git/**','**/.data/**','**/.local/**','**/*.sqlite*','**/blobs/**'],
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4180', changeOrigin: false,
        headers: { host:'127.0.0.1:4179' },
      },
    },
  },
});
