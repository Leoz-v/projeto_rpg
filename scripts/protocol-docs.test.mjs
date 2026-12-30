// O contrato em docs/ acompanha o código: versão, histórico e lista de `Intent` (nota 0387).
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { IntentSchema } from '../src/shared/protocol/index.ts';
import { PROTOCOL_VERSION } from '../src/shared/versions.ts';

const read = path => readFileSync(new URL(`../docs/${path}`, import.meta.url), 'utf8');
const index = read('network-protocol.md');
const files = readdirSync(new URL('../docs/protocol/', import.meta.url)).filter(file => file.endsWith('.md'));

/** Nomes citados no texto, inclusive na forma abreviada `encounter.create/update/remove`. */
function mentioned(text) {
  const names = new Set();
  for (const [group] of text.matchAll(/[a-z_]+(?:\.[a-zA-Z0-9_]+)+(?:\/[a-zA-Z0-9_.]+)*/g)) {
    const [first, ...rest] = group.replace(/\.$/, '').split('/');
    names.add(first);
    const prefix = first.slice(0, first.lastIndexOf('.') + 1);
    for (const name of rest) names.add(name).add(prefix + name);
  }
  return names;
}

it('documents the current protocol version', () => {
  expect(/`PROTOCOL_VERSION = (\d+)`/.exec(index)?.[1]).toBe(String(PROTOCOL_VERSION));
  expect(/^- \*\*(\d+):\*\*/m.exec(read('protocol/changelog.md'))?.[1]).toBe(String(PROTOCOL_VERSION));
});

it('links every protocol file from the index', () => {
  expect(files.filter(file => !index.includes(`(protocol/${file})`))).toEqual([]);
});

it('documents every intent', () => {
  const kinds = IntentSchema.options.map(option => option.shape.kind.value);
  // O histórico cita nomes antigos: não vale como documentação.
  const names = mentioned(files.filter(file => file !== 'changelog.md').map(file => read(`protocol/${file}`)).join('\n'));
  expect(kinds.length).toBeGreaterThan(100);
  expect(kinds.filter(kind => !names.has(kind))).toEqual([]);
});
