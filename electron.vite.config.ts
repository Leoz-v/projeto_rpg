import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {
    build: {
      // rules-engine é consumido como fonte TS do workspace: precisa entrar no bundle.
      externalizeDeps: { exclude: ['rules-engine'] },
    },
  },
  preload: {
    build: {
      // Preload roda com sandbox: true e não pode dar require em pacotes; tudo vai no bundle.
      externalizeDeps: false,
    },
  },
  renderer: {
    // A folha vem do workspace local. Resolva os URLs da folha original para
    // os assets versionados; o Vite do app emite os arquivos no mesmo build.
    build: {
      assetsInlineLimit: path => /\.(?:woff2?|ttf|otf)$/i.test(path) || path.replaceAll('\\', '/').includes('/packages/tidy5e-sheet/public/') ? false : undefined,
    },
    resolve: {
      alias: [
        { find: '@renderer', replacement: resolve(import.meta.dirname, 'src/renderer/src') },
        { find: /^(?:\.\.\/)+modules\/tidy5e-sheet\/(.*)$/, replacement: resolve(import.meta.dirname, 'packages/tidy5e-sheet/public').replaceAll('\\', '/') + '/$1' },
      ],
      dedupe: ['react', 'react-dom'],
    },
    plugins: [react()],
  },
});
