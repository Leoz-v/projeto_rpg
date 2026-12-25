import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { isPackagePath, STUDIO_COLLECTIONS, StudioAutomationSchema, StudioManifestSchema, StudioPackRecordsSchema, StudioSupplementsSchema } from '../../shared/compendium-studio';
import { STUDIO_TARGET_SCHEMA, StudioContractSchema } from '../../shared/studio-contract';
import { guardProgram } from './fixtures/reactions';
import { inspectStudioPackage, installStudioAssets, readStudioPackage } from './reader';
import { sha256Hex } from '../assets/store';
import { StudioLibrary } from '../db/studio-library';
import { prepareStudioRevision } from './prepare';
import { studioDefinitionId } from './mapping';

const fixture = fileURLToPath(new URL('./fixtures/v2/', import.meta.url));
const temporary: string[] = [];
async function copyFixture(source = fixture): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'studio-preview-'));
  temporary.push(root);
  await cp(source, root, { recursive: true });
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
  it('mapeia a imunidade pelo ID exportado e conta conjuntos completos de capacidades', async () => {
    const root = await copyFixture(fileURLToPath(new URL('./fixtures/v2-combat/', import.meta.url)));
    await mutate(root, 'manifest.json', StudioManifestSchema, manifest => {
      delete manifest.contract;
      delete manifest.contentDigest;
    });
    const path = 'packs/spells.json';
    const records = StudioPackRecordsSchema.parse(JSON.parse(await readFile(join(root, path), 'utf8')));
    const [guard, other, bolt] = records;
    if (!guard || !other || !bolt) throw new Error('Missing spells');
    guard.castingTime = '1 reaction';
    guard.duration = '1 round';
    guard.range = 'Self';
    delete guard.resolution;
    await writeFile(join(root, path), JSON.stringify(records));
    const program = guardProgram(guard.id, guard.name, [bolt.id]);
    const unsupported = { ...program, spellId: other.id, source: { ...program.source, name: other.name },
      capabilities: ['spell_interrupt', 'conditional_branch'], steps: [{ op: 'branch' }] };
    await mutate(root, 'spell-automation.json', StudioAutomationSchema, data => {
      data.spells[guard.id] = program;
      data.spells[other.id] = unsupported;
    });
    await mutate(root, 'supplements/spells.json', StudioSupplementsSchema, data => {
      data[guard.id] = { ...data[guard.id], flags: { compendiumStudio: { automation: program } } };
      data[other.id] = { ...data[other.id], flags: { compendiumStudio: { automation: unsupported } } };
    });
    const { entries, preview } = await readStudioPackage(join(root, 'manifest.json'));
    expect(preview.spellRules).toEqual({ compiled: 2, native: 1, manual: 0, unsupported: 1 });
    expect(preview.spellCapabilities?.[0]).toEqual({ names: ['conditional_branch', 'spell_interrupt'], total: 1, compiled: 0 });
    const mapped = entries.find(e => e.definition.name === bolt.name)?.definition.id;
    expect(mapped).toMatch(/^homebrew_cst_/);
    expect(entries.find(e => e.definition.name === guard.name)?.definition)
      .toMatchObject({ resolution: [{ reaction: { negates: [mapped] } }] });
  });

  const contract = fileURLToPath(new URL('./fixtures/v2-contract/', import.meta.url));
  it('compila a área e o dano só do programa e preserva a regra nativa quando as cópias divergem', async () => {
    const root = await copyFixture(fileURLToPath(new URL('./fixtures/v2-combat/', import.meta.url)));
    // Variante v2 sem cabeçalho de integridade para testar regras com arquivos distintos.
    await mutate(root, 'manifest.json', StudioManifestSchema, manifest => {
      delete manifest.contract;
      delete manifest.contentDigest;
    });
    await mutate(root, 'packs/spells.json', StudioPackRecordsSchema, records => {
      const spell = records.find(r => r.name === 'Tidal Ring');
      if (!spell) throw new Error('Missing spell');
      delete spell.area;
      delete spell.resolution;
    });
    const path = join(root, 'manifest.json');
    const first = await readStudioPackage(path);
    expect(first.preview.spellRules?.compiled).toBe(3);
    expect(first.entries.find(e => e.definition.name === 'Tidal Ring')?.definition).toMatchObject({
      area: { shape: 'sphere', radius: 10 }, resolution: [{ kind: 'save', damage: [{ dice: '2d8', perSlot: '1d8' }] }],
    });
    const sidecar = join(root, 'spell-automation.json');
    const original = await readFile(sidecar, 'utf8');
    await writeFile(sidecar, original.replace('2d8', '8d8').replace('2d6', '6d6'));
    const second = await readStudioPackage(path);
    expect(second.preview.spellRules).toEqual({ compiled: 1, native: 1, manual: 1, unsupported: 2 });
    expect(second.entries.find(e => e.definition.name === 'Tidal Ring')?.definition).toMatchObject({ resolution: [] });
    expect(second.entries.find(e => e.definition.name === 'Signal Bolt')?.definition)
      .toMatchObject({ resolution: [{ damage: [{ dice: '2d6' }] }] });
  });

  it('confere as 14 coleções geradas pelo Studio, vínculos, arte e teleporte compilado', async () => {
    const { preview, library, entries } = await readStudioPackage(join(contract, 'manifest.json'));
    expect(preview.packs.map(pack => pack.id).sort()).toEqual(Object.keys(STUDIO_COLLECTIONS).sort());
    expect(preview).toMatchObject({ records: 14, assets: 2, automation: 1, dependencies: 1, importable: 8 });
    expect(preview.spellRules?.compiled).toBe(1);
    expect(library.namespace).toBe('module:prism');
    const classId = entries.find(entry => entry.kind === 'class')?.definition.id;
    expect(classId).toMatch(/^homebrew_cst_/);
    expect(entries.find(entry => entry.kind === 'subclass')?.definition.classId).toBe(classId);
    const spell = entries.find(entry => entry.kind === 'spell');
    expect(spell?.definition.classes).toEqual([classId]);
    expect(spell?.definition).not.toHaveProperty('automation');
    expect(library.records.find(record => record.collection === 'creatures')?.metadata)
      .toMatchObject({ tokenVariants: [expect.any(String), expect.any(String)] });
  });

  it('aceita origem solta, relatório pós-validação e coleção vazia', async () => {
    const path = fileURLToPath(new URL('./fixtures/v2-loose/manifest.json', import.meta.url));
    const { library, preview } = await readStudioPackage(path);
    expect(library.namespace).toBe('loose:prism_tools');
    expect(preview.packs.find(pack => pack.id === 'spells')?.total).toBe(0);
    expect(preview.importable).toBe(1);
  });

  it('mantém os contratos anteriores e importa componentes textuais sem inventar consumo', async () => {
    const previous = 'projeto-rpg/schemas@bd0ff64dac0e7565e6cf3ad5a326c968b6299a12';
    for (const targetSchema of [STUDIO_TARGET_SCHEMA, previous]) {
      expect(StudioContractSchema.safeParse({ version: 1, targetSchema, namespace: 'loose:fixture' }).success).toBe(true);
    }
    const root = await copyFixture();
    await mutate(root, 'packs/spells.json', StudioPackRecordsSchema, records => {
      const spell = records[0];
      if (!spell) throw new Error('Missing spell');
      spell.components = { verbal: true, somatic: false, material: 'One candle, consumed' };
    });
    const { entries } = await readStudioPackage(join(root, 'manifest.json'));
    const spell = entries.find(entry => entry.kind === 'spell')?.definition;
    expect(spell).toMatchObject({ components: { material: 'One candle, consumed' } });
    expect(spell).not.toHaveProperty('materialRequirements');
  });

  it('recusa revisão de schema desconhecida antes de abrir arquivos da coleção', async () => {
    const root = await copyFixture(contract);
    const file = join(root, 'manifest.json');
    await writeFile(file, (await readFile(file, 'utf8')).replace('projeto-rpg/schemas@', 'future@'));
    await rm(join(root, 'catalog.json'));
    await expect(readStudioPackage(file)).rejects.toThrow('Contrato de pacote incompatível');
  });

  it.each(['packs/equipment.json', 'supplements/equipment.json', 'catalog.json'])('detecta alteração válida em %s', async path => {
    const root = await copyFixture(contract);
    const file = join(root, path);
    await writeFile(file, (await readFile(file, 'utf8')).replace('Copper Lens', 'Glass Lens'));
    await expect(readStudioPackage(join(root, 'manifest.json'))).rejects.toThrow('SHA-256');
  });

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

  it('resolve alias externo declarado, preserva a trava e não cria rascunho sem provedor', async () => {
    const root = await copyFixture();
    const reference = { alias: 'fixture_external_class', kind: 'class' as const, namespace: 'module:provider',
      sourcePack: 'classes', sourceId: 'external-class', revision: 'a'.repeat(64) };
    await mutate(root, 'manifest.json', StudioManifestSchema, manifest => { manifest.externalReferences = [reference]; });
    await mutate(root, 'packs/spells.json', StudioPackRecordsSchema, records => {
      if (records[0]) records[0].classes = [reference.alias];
    });
    const inspection = await readStudioPackage(join(root, 'manifest.json'));
    const expected = { namespace: reference.namespace, revision: reference.revision, kind: reference.kind,
      id: studioDefinitionId(reference.namespace, reference) };
    expect(inspection.preview.externalDependencies).toEqual([expected]);
    expect(inspection.preview.importable).toBe(1);
    const record = inspection.library.records.find(row => row.collection === 'spells');
    expect(record?.payload).toMatchObject({ kind: 'spell', definition: { classes: [expected.id] } });
    expect(record?.requiresExternalPackage).toBe(true);
    if (!record) throw new Error('Missing spell');
    const database = join(root, 'library.db');
    const library = StudioLibrary.open(database);
    try {
      expect(library.install(inspection.library, 1).externalDependencies).toEqual([expected]);
      expect(library.browse({ revision: inspection.revision, query: '', page: 0 }).entries.find(row => row.id === record.id))
        .toMatchObject({ requiresExternalPackage: true });
      expect(() => library.resolveSelection({ revision: inspection.revision, ids: [record.id] })).toThrow('pacote externo');
    } finally { library.close(); }
    const descriptor = prepareStudioRevision(database, inspection.revision, join(root, 'cache'));
    expect(descriptor.dependencies).toEqual([expected]);
    await mutate(root, 'manifest.json', StudioManifestSchema, manifest => { manifest.externalReferences = []; });
    const undeclared = await readStudioPackage(join(root, 'manifest.json'));
    expect(undeclared.library.records.find(row => row.collection === 'spells')?.status).toBe('blocked');
  });

  it('vincula só referências ausentes a entradas instaladas do tipo correto e fixa a revisão', async () => {
    const root = await copyFixture();
    const file = join(root, 'manifest.json');
    const alias = 'missing_class';
    await mutate(root, 'packs/spells.json', StudioPackRecordsSchema, records => {
      if (records[0]) records[0].classes = [alias];
    });
    const before = await readStudioPackage(file);
    expect(before.preview.review?.missing).toEqual([{ alias, kind: 'class', path: '/classes/0', label: 'Sample spell' }]);
    const provider = await readStudioPackage(join(contract, 'manifest.json'));
    const library = StudioLibrary.open(':memory:');
    try {
      const { revision } = library.install(provider.library, 1);
      const entry = library.browse({ revision, query: 'Wayfinder', collection: 'classes', page: 0 }).entries[0];
      if (!entry) throw new Error('Missing class');
      const selection = { alias, kind: 'class' as const, revision, id: entry.id };
      expect(() => library.resolveProviders([{ ...selection, kind: 'item' }])).toThrow('incompatível');
      expect(() => library.resolveProviders([{ ...selection, revision: 'a'.repeat(64) }])).toThrow('indisponível');
      const [link] = library.resolveProviders([selection]);
      if (!link) throw new Error('Missing link');
      const after = await readStudioPackage(file, [link]);
      expect(after.sourceDigest).toBe(before.sourceDigest);
      expect(after.revision).not.toBe(before.revision);
      expect(after.entries.map(entry => entry.kind)).toEqual(['item']);
      expect(after.library.records.find(record => record.collection === 'spells')).toMatchObject({
        status: 'ready', requiresExternalPackage: true,
        payload: { definition: { classes: [studioDefinitionId(link.namespace, link)] } },
      });
      expect(library.install(after.library, 2).externalDependencies).toMatchObject([{ revision, kind: 'class' }]);
      expect((await readStudioPackage(file, [{ ...link, revision: 'b'.repeat(64) }])).revision).not.toBe(after.revision);
      expect((await readStudioPackage(file, [])).revision).toBe(before.revision);
      await expect(readStudioPackage(file, [{ ...link, alias: 'wizard' }])).rejects.toThrow('inválido');
      await expect(readStudioPackage(file, [{ ...link, kind: 'item' }])).rejects.toThrow('inválido');
      await expect(readStudioPackage(file, [{ ...link, namespace: before.library.namespace }])).rejects.toThrow('inválido');
    } finally { library.close(); }
  });

  it('aceita metadados opcionais do novo produtor', async () => {
    const root = await copyFixture();
    await mutate(root, 'manifest.json', StudioManifestSchema, manifest => {
      manifest.producer = { version: '2.0.0', rulesSchema: 'sha256:' + 'a'.repeat(64) };
    });
    expect((await inspectStudioPackage(join(root, 'manifest.json'))).producer?.version).toBe('2.0.0');
  });

  it('instala imagens pelos bytes reais mesmo com extensão trocada, aceita WebM/MP4 e ignora arquivos corrompidos', async () => {
    const root = await copyFixture();
    const assetDir = join(root, 'assets');
    const outStore = await mkdtemp(join(tmpdir(), 'studio-store-'));
    temporary.push(outStore);
    await mkdir(assetDir, { recursive: true });

    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webmBytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]);
    const mp4Bytes = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
    const corruptBytes = Buffer.from('404: Not Found');

    // PNG salvo com extensão .webp (como ícones oficiais do Foundry dnd5e)
    const misnamedPath = `assets/${sha256Hex(pngBytes)}.webp`;
    const webmPath = `assets/${sha256Hex(webmBytes)}.webm`;
    const mp4Path = `assets/${sha256Hex(mp4Bytes)}.mp4`;
    const corruptPath = `assets/${sha256Hex(corruptBytes)}.webp`;

    await writeFile(join(root, misnamedPath), pngBytes);
    await writeFile(join(root, webmPath), webmBytes);
    await writeFile(join(root, mp4Path), mp4Bytes);
    await writeFile(join(root, corruptPath), corruptBytes);

    const installed = await installStudioAssets(
      join(root, 'manifest.json'),
      [misnamedPath, webmPath, mp4Path, corruptPath],
      outStore,
    );
    expect(installed).toEqual([
      { path: misnamedPath, status: 'ready', sha256: sha256Hex(pngBytes) },
      { path: webmPath, status: 'ready', sha256: sha256Hex(webmBytes) },
      { path: mp4Path, status: 'ready', sha256: sha256Hex(mp4Bytes) },
      { path: corruptPath, status: 'unsupported' },
    ]);
  });
});
