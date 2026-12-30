import { expect, it } from 'vitest';
import { select, tail } from './check-changed.mjs';

it('runs nothing for documentation', () => {
  expect(select(['docs/roadmap.md', 'CLAUDE.md'])).toEqual({ typecheck: false, lint: [], tests: [], e2e: [] });
});

it('picks the checks by file', () => {
  expect(select(['src/main/index.ts', 'packages/rules-engine/src/srd/data/spells.json', 'e2e/content.spec.ts'])).toEqual({
    typecheck: true,
    lint: ['src/main/index.ts', 'e2e/content.spec.ts'],
    tests: ['src/main/index.ts', 'packages/rules-engine/src/srd/data/spells.json'],
    e2e: ['e2e/content.spec.ts'],
  });
});

it('runs every test when the dependencies or the configuration change', () => {
  expect(select(['pnpm-lock.yaml']).tests).toBe('all');
  expect(select(['packages/rules-engine/package.json']).tests).toBe('all');
  expect(select(['eslint.config.mjs']).lint).toBe('all');
});

it('falls back to everything when too many files change', () => {
  const plan = select(Array.from({ length: 151 }, (_, i) => `src/shared/file-${i}.ts`));
  expect(plan.tests).toBe('all');
  expect(plan.lint).toBe('all');
});

it('shows only the end of a long output, without colors', () => {
  expect(tail('\u001b[31ma\u001b[0m\nb\nc\n', 2)).toBe('(… 1 linhas antes)\nb\nc');
  expect(tail('a\nb', 2)).toBe('a\nb');
});
