import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AssetStore } from '../assets/store';
import { StudioLibrary } from './studio-library';
import { installStudioAssets, readStudioPackage } from '../compendium-studio/reader';

const manifest = fileURLToPath(new URL('../compendium-studio/fixtures/v2/manifest.json', import.meta.url));

describe('biblioteca instalada de compêndios', () => {
  it('protege provedores e campanhas, remove só a revisão escolhida e permite reinstalar', async () => {
    const { library: pkg } = await readStudioPackage(manifest);
    const library = StudioLibrary.open(':memory:');
    const campaigns = { assertStudioRevisionUnused: () => undefined };
    const other = 'f'.repeat(64);
    try {
      library.install(pkg, 1);
      library.install({ ...pkg, revision: other, namespace: 'module:other', externalDependencies: [{
        namespace: pkg.namespace, revision: pkg.revision, kind: 'item', id: 'homebrew_cst_' + 'a'.repeat(64),
      }] }, 2);
      expect(() => library.removeRevision(pkg.revision, campaigns)).toThrow('necessária');
      expect(() => library.removeRevision(other, {
        assertStudioRevisionUnused: () => { throw new Error('em uso'); },
      })).toThrow('em uso');
      expect(library.list()).toHaveLength(2);
      expect(library.removeRevision(other, campaigns)).toMatchObject([{ revision: pkg.revision }]);
      expect(library.browse({ revision: other, query: '', page: 0 }).total).toBe(0);
      expect(library.browse({ revision: pkg.revision, query: '', page: 0 }).total).toBe(3);
      expect(library.removeRevision(pkg.revision, campaigns)).toEqual([]);
      expect(() => library.removeRevision(pkg.revision, campaigns)).toThrow('não instalada');
      expect(library.install(pkg, 3).records).toBe(3);
    } finally { library.close(); }
  });

  it('instala uma revisão idempotente, permite pesquisa e lê referências sem executar código', async () => {
    const { library: pkg } = await readStudioPackage(manifest);
    const library = StudioLibrary.open(':memory:');
    try {
      const first = library.install(pkg, 1);
      expect(library.install(pkg, 2)).toEqual(first);
      expect(library.list()).toHaveLength(1);
      const page = library.browse({ revision: pkg.revision, query: 'sample', page: 0 });
      expect(page.total).toBe(3);
      const journal = page.entries.find(entry => entry.collection === 'journals');
      if (!journal) throw new Error('missing fixture journal');
      expect(library.detail({ revision: pkg.revision, id: journal.id }).sections).toContainEqual({ title: 'Notes', text: 'Sample notes.' });
      expect(() => library.resolveSelection({ revision: pkg.revision, ids: [journal.id] })).toThrow('sem definição nativa');
      const gear = page.entries.find(entry => entry.collection === 'equipment');
      if (!gear) throw new Error('missing gear');
      expect(library.resolveSelection({ revision: pkg.revision, ids: [gear.id] })).toMatchObject([{ kind: 'item' }]);
      expect(library.browse({ revision: pkg.revision, query: 'JOURNAL', page: 0 }).total).toBe(1);
    } finally { library.close(); }
  });

  it('limita mídia e vínculos do diário e da tabela aos registros verificados da própria revisão', async () => {
    const { library: pkg } = await readStudioPackage(manifest);
    const journal = pkg.records.find(row => row.collection === 'journals');
    const item = pkg.records.find(row => row.collection === 'equipment');
    if (!journal || !item) throw new Error('Missing fixture records');
    const digest = 'a'.repeat(64);
    const path = 'assets/' + digest + '.png';
    const remote = 'https://example.invalid/never-fetch';
    journal.reference = { pages: [
      { name: 'Mapa', image: path, item: item.id },
      { name: 'Notas', text: 'Texto preservado', image: remote, spells: ['absent', item.id] },
    ] };
    const other = 'b'.repeat(64);
    const library = StudioLibrary.open(':memory:');
    try {
      library.install(pkg, 1, [{ path, status: 'ready', sha256: digest }]);
      const detail = library.detail({ revision: pkg.revision, id: journal.id });
      expect(detail.sections).toEqual([{ title: 'Mapa', text: '', image: digest },
        { title: 'Notas', text: 'Texto preservado', missingImage: true }]);
      expect(detail.links).toEqual([{ id: item.id, name: item.name }]);
      expect(detail.missingLinks).toBe(1);
      expect(JSON.stringify(detail)).not.toContain(remote);
      const table = { ...journal, collection: 'tables', reference: { results: [
        { text: 'Resultado', range: [1, 2], image: path, link: item.id },
        { text: 'x'.repeat(8100) },
      ] } };
      library.install({ ...pkg, revision: other, records: [table] }, 2);
      const isolated = library.detail({ revision: other, id: table.id });
      expect(isolated.sections[0]).toEqual({ title: '1–2', text: 'Resultado', missingImage: true });
      expect(isolated.links).toEqual([]);
      expect(isolated.missingLinks).toBe(1);
      expect(isolated.truncated).toBe(true);
    } finally { library.close(); }
  });

  it('indexa mais de mil registros e copia apenas o fechamento de dependências selecionado', async () => {
    const { library: pkg } = await readStudioPackage(manifest);
    const sample = pkg.records.find(record => record.payload?.kind === 'item');
    if (sample?.payload?.kind !== 'item') throw new Error('missing gear');
    const payload = sample.payload;
    const records = Array.from({ length: 1105 }, (_, index) => ({
      ...sample, id: 'entry_' + String(index), sourceId: 'source_' + String(index),
      name: 'Fixture ' + String(index).padStart(4, '0'),
      payload: { ...payload, definition: { ...payload.definition, id: 'homebrew_fixture_' + String(index) } },
      dependencies: index === 0 ? ['entry_1'] : index === 1 ? ['entry_0'] : [],
    }));
    const library = StudioLibrary.open(':memory:');
    try {
      library.install({ ...pkg, records }, 1);
      expect(library.browse({ revision: pkg.revision, query: '', page: 1 })).toMatchObject({ total: 1105, page: 1 });
      expect(library.browse({ revision: pkg.revision, query: 'Fixture 0030', page: 0 }).entries).toHaveLength(1);
      expect(library.resolveSelection({ revision: pkg.revision, ids: ['entry_0'] })).toHaveLength(2);
      expect(() => library.resolveSelection({ revision: pkg.revision, ids: records.map(row => row.id) })).toThrow('limite');
    } finally { library.close(); }
  });

  it('verifica hash e formato dos assets e preserva bytes de SVG estático', async () => {
    const root = await mkdtemp(join(tmpdir(), 'studio-assets-'));
    try {
      await mkdir(join(root, 'assets'));
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a42cAAAAASUVORK5CYII=', 'base64');
      const pngHash = createHash('sha256').update(png).digest('hex');
      const pngPath = 'assets/' + pngHash + '.png';
      await writeFile(join(root, pngPath), png);
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="256"><rect width="512" height="256" fill="red"/></svg>');
      const svgPath = 'assets/' + createHash('sha256').update(svg).digest('hex') + '.svg';
      await writeFile(join(root, svgPath), svg);
      const assets = await installStudioAssets(join(root, 'manifest.json'), [pngPath, svgPath], join(root, 'cache'));
      expect(assets[0]).toEqual({ path: pngPath, status: 'ready', sha256: pngHash });
      expect(assets[1]).toMatchObject({path:svgPath,status:'ready'});
      const converted=assets.find(asset=>asset.path===svgPath);
      if(!converted?.sha256) throw new Error('SVG ausente');
      const image=new AssetStore(join(root,'cache')).read(converted.sha256);
      expect(image?.mime).toBe('image/svg+xml');
      expect(image?.bytes.equals(svg)).toBe(true);
      expect(converted.sha256).toBe(createHash('sha256').update(svg).digest('hex'));
      const {library:pkg}=await readStudioPackage(manifest);
      const library=StudioLibrary.open(':memory:');
      try {
        const first=library.install(pkg,1,[{path:svgPath,status:'unsupported'}]);
        expect(first.unsupportedAssets).toBe(1);
        const updated=library.install(pkg,2,assets);
        expect(updated).toMatchObject({revision:pkg.revision,installedAt:1,installedAssets:2,unsupportedAssets:0});
        expect(library.install(pkg,3,[{path:svgPath,status:'unsupported'}])).toEqual(updated);
      } finally {library.close();}
      await writeFile(join(root, pngPath), 'tampered');
      await expect(installStudioAssets(join(root, 'manifest.json'), [pngPath], join(root, 'cache'))).rejects.toThrow('Hash da imagem');
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
