import { StudioLibrary } from '../db/studio-library';
import { AssetStore } from '../assets/store';
import { ActiveStudioPackageSchema, MAX_STUDIO_SHARD_BYTES, MAX_STUDIO_PACKAGE_BYTES, type ActiveStudioPackage } from '../../shared/protocol/studio-packages';
import type { ContentPayload } from '../../shared/protocol/content';

/** Converte uma revisão imutável em fragmentos de regras no cache de assets.
 * Nenhum suplemento, imagem ou programa de automação faz parte dos fragmentos. */
export function prepareStudioRevision(database: string, revision: string, assetDirectory: string): ActiveStudioPackage {
  const library = StudioLibrary.open(database);
  try {
    const pkg = library.list().find(entry => entry.revision === revision);
    if (!pkg || !pkg.ready) throw new Error('Revisão instalada sem regras compatíveis.');
    const store = new AssetStore(assetDirectory);
    const shards: string[] = [];
    let records = 0, bytes = 0, chunkBytes = 0;
    let chunk: ContentPayload[] = [];
    function flush(): void {
      if (!chunk.length) return;
      const payload = Buffer.from(JSON.stringify({ format: 'vtt-studio-rules', version: 1, revision, index: shards.length, entries: chunk }));
      if (payload.length > MAX_STUDIO_SHARD_BYTES) throw new Error('Fragmento de regras grande demais.');
      bytes += payload.length;
      if (bytes > MAX_STUDIO_PACKAGE_BYTES) throw new Error('Pacote de regras acima do limite.');
      shards.push(store.put(payload).sha256);
      chunk = [];
      chunkBytes = 0;
    }
    for (const entry of library.readyPayloads(revision)) {
      const size = Buffer.byteLength(JSON.stringify(entry), 'utf8') + 1;
      if (chunk.length && chunkBytes + size > MAX_STUDIO_SHARD_BYTES - 512) flush();
      chunk.push(entry);
      chunkBytes += size;
      records++;
    }
    flush();
    if (records !== pkg.ready) throw new Error('Quantidade de regras alterada na revisão.');
    return ActiveStudioPackageSchema.parse({ revision, namespace: pkg.namespace, title: pkg.title, version: pkg.version, records, bytes, shards });
  } finally { library.close(); }
}
