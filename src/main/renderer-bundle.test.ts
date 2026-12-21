import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { expect, it } from 'vitest';

/**
 * O compêndio fica no processo main (notas 0022 e 0266): um import de valor de
 * `rules-engine`, em vez de um subcaminho, traz ~2 MB de JSON para a tela.
 */
const ALLOWED = ['encounters.json', 'travel.json'];

it('keeps the SRD compendium out of the renderer bundle', { timeout: 60_000 }, async () => {
  const root = resolve(import.meta.dirname, '../renderer');
  const result = await build({
    configFile: false, root, logLevel: 'silent', plugins: [react()],
    resolve: { alias: { '@renderer': resolve(root, 'src') }, dedupe: ['react', 'react-dom'] },
    build: { write: false, minify: false },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ('output' in r ? r.output : []));
  const modules = outputs.flatMap((o) => (o.type === 'chunk' ? Object.keys(o.modules) : [])).map((id) => id.replaceAll('\\', '/'));
  expect(modules.length).toBeGreaterThan(100);
  const data = modules.flatMap((id) => /\/srd\/data\/([^/?]+)/.exec(id)?.[1] ?? []);
  expect(data.filter((name) => !ALLOWED.includes(name))).toEqual([]);
});
