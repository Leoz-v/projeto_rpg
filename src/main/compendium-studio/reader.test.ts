import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { isPackagePath, StudioManifestSchema, StudioPackRecordsSchema } from '../../shared/compendium-studio';
import { inspectStudioPackage } from './reader';

const fixture = fileURLToPath(new URL('./fixtures/v2/', import.meta.url));
const temporary: string[] = [];
async function copyFixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'studio-preview-'));
  temporary.push(root);
  await cp(fixture, root, { recursive: true });
  return root;
}
async function mutate<T>(root: string, path: string, schema: z.ZodType<T>, change: (value: T) => void): Promise<void> {
  const file = join(root, path);
  const data = schema.parse(JSON.parse(await readFile(file, 'utf8')));
  change(data);
  await writeFile(file, JSON.stringify(data));
}
afterEach(async () => {
  for (const root of temporary.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('prévia de pacote Compendium Studio', () => {
  it('lê uma exportação v2 real com item, magia e diário', async () => {
    const result = await inspectStudioPackage(join(fixture, 'manifest.json'));
    expect(result).toMatchObject({ id: 'fixture', records: 3, assets: 0, automation: 0, warningCount: 0 });
    expect(result.packs.map(({ id, schemaCompatible, invalid, referenceOnly }) => ({ id, schemaCompatible, invalid, referenceOnly }))).toEqual([
      { id: 'equipment', schemaCompatible: 1, invalid: 0, referenceOnly: 0 },
      { id: 'spells', schemaCompatible: 1, invalid: 0, referenceOnly: 0 },
      { id: 'journals', schemaCompatible: 0, invalid: 0, referenceOnly: 1 },
    ]);
    expect(result.packs.map(pack => pack.referenceReady)).toEqual([1, 1, 0]);
    expect(result).not.toHaveProperty('supplements');
  });

  it.each(['../outside.json', 'C:/outside.json', '/outside.json', 'assets\\outside.json', 'assets/a.json:stream',
    'assets/../outside.json', 'assets/con.json', 'assets/a.json.', 'assets/a.json ', 'assets//a.json'])('recusa caminho %s', (path) => {
    expect(isPackagePath(path)).toBe(false);
  });

  it('recusa um caminho fora do pacote ou uma versão desconhecida', async () => {
    const root = await copyFixture();
    await mutate(root, 'manifest.json', StudioManifestSchema, manifest => { manifest.catalog = '../outside.json'; });
    await expect(inspectStudioPackage(join(root, 'manifest.json'))).rejects.toThrow('Estrutura de pacote inválida');
    await writeFile(join(root, 'manifest.json'), JSON.stringify({ formatVersion: 3 }));
    await expect(inspectStudioPackage(join(root, 'manifest.json'))).rejects.toThrow('Estrutura de pacote inválida');
  });

  it('recusa caminhos repetidos mesmo com diferença de maiúsculas', async () => {
    const root = await copyFixture();
    await mutate(root, 'manifest.json', StudioManifestSchema, manifest => { manifest.assets = 'CATALOG.json'; });
    await expect(inspectStudioPackage(join(root, 'manifest.json'))).rejects.toThrow('Arquivo de pacote repetido');
  });

  it('recusa contagem adulterada', async () => {
    const root = await copyFixture();
    await mutate(root, 'manifest.json', StudioManifestSchema, manifest => {
      const pack = manifest.packs[0];
      if (pack) pack.count = 4;
    });
    await expect(inspectStudioPackage(join(root, 'manifest.json'))).rejects.toThrow('Quantidade');
  });

  it('mostra definições incompatíveis sem publicar', async () => {
    const root = await copyFixture();
    await mutate(root, 'packs/equipment.json', StudioPackRecordsSchema, records => {
      const record = records[0];
      if (record) record.kind = 'wrong';
    });
    const result = await inspectStudioPackage(join(root, 'manifest.json'));
    expect(result.packs[0]).toMatchObject({ schemaCompatible: 0, invalid: 1 });
    expect(result.warningCount).toBe(1);
  });

  it('recusa junction que aponta para fora da raiz', async () => {
    const root = await copyFixture();
    const outside = await copyFixture();
    await rm(join(root, 'packs'), { recursive: true, force: true });
    await symlink(join(outside, 'packs'), join(root, 'packs'), 'junction');
    await expect(inspectStudioPackage(join(root, 'manifest.json'))).rejects.toThrow('Arquivo ou diretório de pacote inválido');
  });

  it('recusa JSON com estrutura excessivamente profunda', async () => {
    const root = await copyFixture();
    await writeFile(join(root, 'dependencies.json'), '{"x":'.repeat(70) + '0' + '}'.repeat(70));
    await expect(inspectStudioPackage(join(root, 'manifest.json'))).rejects.toThrow('estrutura profunda');
  });

  it('aceita metadados opcionais do novo produtor', async () => {
    const root = await copyFixture();
    await mutate(root, 'manifest.json', StudioManifestSchema, manifest => {
      manifest.producer = { version: '2.0.0', rulesSchema: 'sha256:' + 'a'.repeat(64) };
    });
    expect((await inspectStudioPackage(join(root, 'manifest.json'))).producer?.version).toBe('2.0.0');
  });
});
