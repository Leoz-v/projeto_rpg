import { globSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../renderer/src');
const cssImports = (file: string): string[] => [...readFileSync(file, 'utf8').matchAll(/^import '([^']+\.css)';/gm)].map((m) => join(dirname(file), m[1] ?? ''));

it('lists every stylesheet up front, so loading the table later cannot change the cascade', () => {
  const listed = new Set(cssImports(join(root, 'styles/index.ts')));
  const used = globSync('**/*.{ts,tsx}', { cwd: root }).flatMap((file) => cssImports(join(root, file)));
  expect(used.length).toBeGreaterThan(listed.size);
  expect([...new Set(used)].filter((file) => !listed.has(file))).toEqual([]);
});
