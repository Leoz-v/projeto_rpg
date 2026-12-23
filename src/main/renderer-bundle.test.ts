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

  // A mesa fica fora do que a tela inicial espera (nota 0318): segue os imports estáticos da abertura.
  const chunks = new Map(outputs.flatMap((o) => (o.type === 'chunk' ? [[o.fileName, o] as const] : [])));
  const opening = new Set<string>();
  const visit = (name: string): void => {
    const chunk = chunks.get(name);
    if (!chunk || opening.has(name)) return;
    opening.add(name);
    chunk.imports.forEach(visit);
  };
  for (const chunk of chunks.values()) {
    if (chunk.isEntry || Object.keys(chunk.modules).some((id) => id.replaceAll('\\', '/').endsWith('/src/app-root.tsx'))) visit(chunk.fileName);
  }
  const first = [...opening].flatMap((name) => Object.keys(chunks.get(name)?.modules ?? {})).map((id) => id.replaceAll('\\', '/'));
  expect(first.some((id) => id.endsWith('/components/Lobby.tsx'))).toBe(true);
  expect(first.filter((id) => /\/components\/(TableScreen|MapView|TidySheetHost|IntegratedDice)\.tsx$|\/node_modules\/(pixi\.js|@pixi|three)\//.test(id))).toEqual([]);
});
