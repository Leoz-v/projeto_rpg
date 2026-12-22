import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { allTests, needsE2e, split } from './e2e-split.mjs';

it('deals every test exactly once, evenly', () => {
  const tests = allTests();
  const parts = split(tests);
  expect(parts).toHaveLength(12);
  expect(parts.flat().sort()).toEqual([...tests].sort());
  const sizes = parts.map((part) => part.length);
  expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  expect(split(['a', 'b'])).toEqual([['a'], ['b']]);
});

it('finds the tests by line, so every spec must declare them at the top level', () => {
  const tests = allTests();
  for (const name of readdirSync('e2e').filter((file) => file.endsWith('.spec.ts'))) {
    const source = readFileSync(`e2e/${name}`, 'utf8');
    // `test.only`, `test.describe` ou um teste recuado ficariam fora da divisão.
    expect(source.match(/\btest(\.\w+)?\(\s*['"`]/g)?.length, name).toBe(tests.filter((test) => test.startsWith(`e2e/${name}:`)).length);
  }
});

it('skips the suite only when nothing but documentation changed', () => {
  expect(needsE2e(['README.md', 'docs/decisions/0001-x.md', 'design/DESIGN.md'])).toBe(false);
  expect(needsE2e(['README.md', 'src/main/index.ts'])).toBe(true);
  expect(needsE2e([])).toBe(true);
});
