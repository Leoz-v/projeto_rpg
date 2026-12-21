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
    build: {
      // O padrão do electron-vite é não minificar (nota 0266).
      minify: true,
      // Os mapas ficam fora do instalador e vão à parte na release, para ler os erros relatados.
      sourcemap: 'hidden',
      // Preserve local Tidy assets and fonts as files under the renderer CSP.
      assetsInlineLimit: path => /\.(?:woff2?|ttf|otf)$/i.test(path) || path.replaceAll('\\', '/').includes('/src/renderer/src/tidy/assets/') ? false : undefined,
    },
    resolve: {
      alias: { '@renderer': resolve(import.meta.dirname, 'src/renderer/src') },
      dedupe: ['react', 'react-dom'],
    },
    plugins: [react()],
  },
});
