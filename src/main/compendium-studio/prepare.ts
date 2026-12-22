import { StudioLibrary } from '../db/studio-library';
import { AssetStore } from '../assets/store';
import { ActiveStudioPackageSchema, MAX_STUDIO_SHARD_BYTES, MAX_STUDIO_PACKAGE_BYTES, type ActiveStudioPackage, type StudioArtwork } from '../../shared/protocol/studio-packages';
import type { ContentPayload } from '../../shared/protocol/content';

/** Converte uma revisão imutável em fragmentos de regras no cache de assets.
 * As imagens são apenas hashes verificados; nenhum suplemento ou programa é transmitido. */
export function prepareStudioRevision(database: string, revision: string, assetDirectory: string): ActiveStudioPackage {
  const library = StudioLibrary.open(database);
  try {
    const pkg = library.list().find(entry => entry.revision === revision);
    if (!pkg || !pkg.ready) throw new Error('Revisão instalada sem regras compatíveis.');
    const store = new AssetStore(assetDirectory);
    const shards: string[] = [];
    let records = 0, bytes = 0, chunkBytes = 0;
    let chunk: ContentPayload[] = [];
    let artwork: Record<string, StudioArtwork> = {};
    function flush(): void {
      if (!chunk.length) return;
      const payload = Buffer.from(JSON.stringify({ format: 'vtt-studio-rules', version: 1, revision, index: shards.length, entries: chunk, artwork }));
      if (payload.length > MAX_STUDIO_SHARD_BYTES) throw new Error('Fragmento de regras grande demais.');
      bytes += payload.length;
      if (bytes > MAX_STUDIO_PACKAGE_BYTES) throw new Error('Pacote de regras acima do limite.');
      shards.push(store.put(payload).sha256);
      chunk = [];
      artwork = {};
      chunkBytes = 0;
    }
    for (const { payload: entry, artwork: original } of library.readyEntriesWithArtwork(revision)) {
      const image = original?.image && store.has(original.image) ? original.image : undefined;
      const token = original?.token && store.has(original.token) ? original.token : undefined;
      const variants = (original?.variants ?? []).filter(hash => store.has(hash));
      const art = { ...(image ? { image } : {}), ...(token ? { token } : {}), ...(variants.length ? { variants } : {}) };
      const id = entry.kind + ':' + entry.definition.id;
      const size = Buffer.byteLength(JSON.stringify(entry), 'utf8') + Buffer.byteLength(JSON.stringify({ [id]: art }), 'utf8') + 2;
      if (chunk.length && chunkBytes + size > MAX_STUDIO_SHARD_BYTES - 512) flush();
      chunk.push(entry);
      if (Object.keys(art).length) artwork[id] = art;
      chunkBytes += size;
      records++;
    }
    flush();
    if (records !== pkg.ready) throw new Error('Quantidade de regras alterada na revisão.');
    return ActiveStudioPackageSchema.parse({ revision, namespace: pkg.namespace, title: pkg.title, version: pkg.version, records, bytes, shards,
      ...(pkg.externalDependencies?.length ? { dependencies: pkg.externalDependencies } : {}) });
  } finally { library.close(); }
}
