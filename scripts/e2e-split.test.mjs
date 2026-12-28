import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import Timings from '../e2e/support/timings.ts';
import { allTests, needsE2e, readTimings, split } from './e2e-split.mjs';

const sample = ['a', 'b', 'c', 'd', 'e'].map(key => ({ key, selector: key + ':1' }));

it('keeps round-robin distribution on a cold start, including small suites', () => {
  expect(split(sample, 2)).toEqual([['a:1', 'c:1', 'e:1'], ['b:1', 'd:1']]);
  expect(split(sample.slice(0, 2))).toEqual([['a:1'], ['b:1']]);
  expect(split([])).toEqual([]);
});

it('separates expensive cases and estimates missing cases from current tests', () => {
  const timings = new Map([['a', 90], ['b', 10], ['c', 60], ['d', 10], ['e', 10]]);
  expect(split(sample, 2, timings)).toEqual([['a:1'], ['c:1', 'b:1', 'd:1', 'e:1']]);
  timings.delete('c');
  timings.set('removed', 1000);
  expect(split(sample, 2, timings)).toEqual([['a:1'], ['b:1', 'c:1', 'd:1', 'e:1']]);
});

it('schedules every current selector exactly once with stable timing keys', () => {
  const tests = allTests();
  const parts = split(tests, 12, new Map(tests.map((test, i) => [test.key, i + 1])));
  expect(parts).toHaveLength(12);
  expect(parts.flat().sort()).toEqual(tests.map(test => test.selector).sort());
  expect(new Set(tests.map(test => test.key)).size).toBe(tests.length);
  expect(parts.filter(part => part.some(selector => selector.includes('display-window.spec.ts')))).toHaveLength(1);
});

it('finds the tests by line, so every spec must declare them at the top level', () => {
  const tests = allTests();
  for (const name of readdirSync('e2e').filter((file) => file.endsWith('.spec.ts'))) {
    const source = readFileSync(`e2e/${name}`, 'utf8');
    // `test.only`, `test.describe` ou um teste recuado ficariam fora da divisão.
    expect(source.match(/\btest(\.\w+)?\(\s*['"`]/g)?.length, name).toBe(tests.filter((test) => test.selector.startsWith(`e2e/${name}:`)).length);
  }
});

it('skips the suite only when nothing but documentation changed', () => {
  expect(needsE2e(['README.md', 'docs/decisions/0001-x.md', 'design/DESIGN.md'])).toBe(false);
  expect(needsE2e(['README.md', 'src/main/index.ts'])).toBe(true);
  expect(needsE2e([])).toBe(true);
});

it('loads only valid measurements and tolerates missing or damaged shards', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vtt-timings-'));
  try {
    expect(readTimings(join(dir, 'missing')).size).toBe(0);
    writeFileSync(join(dir, 'timings-0.json'), '{"a":12,"b":-5,"c":"50"}');
    writeFileSync(join(dir, 'timings-1.json'), '{');
    writeFileSync(join(dir, 'timings-2.json'), '{"d":23}');
    expect([...readTimings(dir)].sort()).toEqual([['a', 12], ['d', 23]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('matches escaped titles with the Playwright reporter after a line moves', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vtt-title-'));
  try {
    const file = join(dir, 'roll.spec.ts');
    const title = "Ana's roll: 'hit', Bruno's reply";
    const source = "test('Ana\\'s roll: \\'hit\\', Bruno\\'s reply', async () => {});";
    writeFileSync(file, source);
    const [original] = allTests(dir);
    vi.stubEnv('E2E_TIMINGS', join(dir, 'timings-0.json'));
    const reporter = new Timings();
    reporter.onTestEnd({ location: { file }, title }, { status: 'passed', duration: 123 });
    reporter.onEnd();
    writeFileSync(file, '\n' + source);
    const [moved] = allTests(dir);
    expect(moved.selector).not.toBe(original.selector);
    expect(moved.key).toBe(original.key);
    expect(readTimings(dir).get(moved.key)).toBe(123);
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});
