import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  resolve: {
    alias: {
      src: path.resolve(import.meta.dirname, 'src'),
    },
  },
  test: {
    name: 'tidy',
    environment: 'node',
    include: ['src/projeto-rpg/**/*.test.ts'],
  },
});
