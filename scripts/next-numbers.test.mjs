import { expect, it } from 'vitest';
import { notesOf, plan, protocolOf } from './next-numbers.mjs';

const main = { label: 'main', files: ['docs/decisions/0001-a.md', 'docs/decisions/0383-b.md', 'docs/decisions/README.md'], protocol: 306, changed: [] };
const pr = (label, extra) => ({ label, files: main.files, protocol: main.protocol, changed: [], ...extra });

it('reads note numbers and the protocol version', () => {
  expect([...notesOf(main.files).keys()]).toEqual([1, 383]);
  expect(protocolOf('export const PROTOCOL_VERSION = 306;')).toBe(306);
  expect(() => protocolOf('nothing')).toThrow();
});

it('uses the next number after main when nothing is reserved', () => {
  expect(plan(main, [])).toEqual({ note: 384, protocol: 307, reserved: [] });
});

it('skips the numbers reserved by open pull requests', () => {
  const result = plan(main, [
    pr('#1', { files: [...main.files, 'docs/decisions/0384-c.md'], protocol: 307, changed: ['src/main/db/campaign-db.ts'] }),
    pr('#2', { files: [...main.files, 'docs/decisions/0385-d.md'] }),
  ]);
  expect(result.note).toBe(386);
  expect(result.protocol).toBe(308);
  expect(result.reserved).toEqual([
    { label: '#1', notes: [384], protocol: 307, migrations: ['src/main/db/campaign-db.ts'] },
    { label: '#2', notes: [385], protocol: undefined, migrations: [] },
  ]);
});

it('ignores a pull request that is behind main', () => {
  expect(plan(main, [pr('#3', { files: ['docs/decisions/0001-a.md'], protocol: 300 })])).toEqual({ note: 384, protocol: 307, reserved: [] });
});
