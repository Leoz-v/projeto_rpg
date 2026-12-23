import { sha256Hex } from '../assets/store';
import { MAX_STUDIO_SHARD_BYTES, StudioShardSchema, type ActiveStudioPackage, type ContentPayload, type ContentKind, type StudioArtwork, type SessionState } from '../../shared/protocol';

export type PackageState = Pick<SessionState, 'compendiumPackages'>;
export type StudioAssetReader = (hash: string) => Promise<Buffer | undefined>;

const EMPTY: readonly ContentPayload[] = [];
interface PreparedRules {
  entries: readonly ContentPayload[];
  artwork: ReadonlyMap<string, StudioArtwork>;
  artworkByName: ReadonlyMap<string, StudioArtwork>;
  hashes: ReadonlySet<string>;
}
const key = (pkg: ActiveStudioPackage): string => JSON.stringify(pkg);
const stateKey = (state: PackageState): string => JSON.stringify(state.compendiumPackages ?? []);
function normalizeArtworkName(name: string): string {
  return name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Só regras nativas verificadas, sem suplementos. Carrega antes de expor o estado
 * ao motor ou renderer; caches por identidade completa dos fragmentos. */
export class StudioPackageResolver {
  private readonly prepared = new Map<string, PreparedRules>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly combined = new Map<string, readonly ContentPayload[]>();
  // A campanha pode publicar uma definição com o mesmo ID. Só a instância
  // verificada do fragmento pertence à revisão do pacote.
  private readonly origins = new WeakMap<object, string>();
  private lastRetained: string | undefined;

  ready(state: PackageState): boolean {
    return (state.compendiumPackages ?? []).every(pkg => this.prepared.has(key(pkg)));
  }

  async prepare(state: PackageState, read: StudioAssetReader): Promise<void> {
    for (const pkg of state.compendiumPackages ?? []) {
      const identity = key(pkg);
      if (this.prepared.has(identity)) {
        const records = this.prepared.get(identity);
        if (records) { this.prepared.delete(identity); this.prepared.set(identity, records); }
        continue;
      }
      let promise = this.pending.get(identity);
      if (!promise) {
        promise = this.load(pkg, read).then(records => {
          this.prepared.set(identity, records);
        }).finally(() => { this.pending.delete(identity); });
        this.pending.set(identity, promise);
      }
      await promise;
    }
  }

  /** Só a visão efetivamente adotada pode retirar revisões do cache. Uma
   * preparação que perdeu a corrida com outra mesa não altera a visão ativa. */
  retain(state: PackageState): void {
    const identity = stateKey(state);
    if (this.lastRetained === identity) return;
    this.lastRetained = identity;
    const active = new Set((state.compendiumPackages ?? []).map(key));
    for (const previous of this.prepared.keys()) if (!active.has(previous)) this.prepared.delete(previous);
    for (const previous of this.combined.keys()) if (previous !== identity) this.combined.delete(previous);
  }
  entries(state: PackageState | undefined): readonly ContentPayload[] {
    if (!state?.compendiumPackages?.length) return EMPTY;
    if (!this.ready(state)) throw new Error('As regras dos pacotes ativos ainda não estão disponíveis.');
    const identity = stateKey(state);
    const cached = this.combined.get(identity);
    if (cached) return cached;
    const entries = state.compendiumPackages.flatMap(pkg => this.prepared.get(key(pkg))?.entries ?? EMPTY);
    this.combined.set(identity, entries);
    return entries;
  }

  revisionOf(definition: object): string | undefined {
    return this.origins.get(definition);
  }

  artwork(state: PackageState | undefined, kind: ContentKind, id: string, name?: string): StudioArtwork | undefined {
    const packages = state?.compendiumPackages ?? [];
    for (const pkg of packages) {
      const artwork = this.prepared.get(key(pkg))?.artwork.get(kind + ':' + id);
      if (artwork) return artwork;
    }
    if (name) {
      const normalized = normalizeArtworkName(name);
      if (normalized) {
        const nameKey = kind + ':' + normalized;
        for (const pkg of packages) {
          const artwork = this.prepared.get(key(pkg))?.artworkByName.get(nameKey);
          if (artwork) return artwork;
        }
      }
    }
    return undefined;
  }

  assetHashes(state: PackageState): Iterable<string> {
    const result = new Set<string>();
    for (const pkg of state.compendiumPackages ?? []) {
      for (const hash of this.prepared.get(key(pkg))?.hashes ?? []) result.add(hash);
    }
    return result;
  }

  private async load(pkg: ActiveStudioPackage, read: StudioAssetReader): Promise<PreparedRules> {
    const records: ContentPayload[] = [];
    const artwork = new Map<string, StudioArtwork>();
    const artworkByName = new Map<string, StudioArtwork>();
    const hashes = new Set<string>();
    const seen = new Set<string>();
    let bytes = 0;
    for (const [index, hash] of pkg.shards.entries()) {
      const buffer = await read(hash);
      if (!buffer || buffer.length > MAX_STUDIO_SHARD_BYTES || sha256Hex(buffer) !== hash) throw new Error('Fragmento de regras ausente ou inválido: ' + hash);
      bytes += buffer.length;
      if (bytes > pkg.bytes) throw new Error('Tamanho de pacote incompatível.');
      const parsed = StudioShardSchema.parse(JSON.parse(buffer.toString('utf8')));
      if (parsed.revision !== pkg.revision || parsed.index !== index) throw new Error('Revisão de fragmento incompatível.');
      const local = new Map<string, { kind: ContentKind; name: string }>();
      for (const entry of parsed.entries) {
        const id = entry.kind + ':' + entry.definition.id;
        if (!entry.definition.id.startsWith('homebrew_cst_') || seen.has(id)) throw new Error('Identidade de regra de pacote inválida.');
        seen.add(id);
        local.set(id, { kind: entry.kind, name: entry.definition.name });
        records.push(entry);
        if (records.length > pkg.records) throw new Error('Contagem de pacote incompatível.');
      }
      for (const [id, art] of Object.entries(parsed.artwork ?? {})) {
        const meta = local.get(id);
        if (!meta) throw new Error('Apresentação sem regra correspondente no fragmento.');
        artwork.set(id, art);
        const normalized = normalizeArtworkName(meta.name);
        if (normalized) {
          const nameKey = meta.kind + ':' + normalized;
          if (!artworkByName.has(nameKey)) artworkByName.set(nameKey, art);
        }
        for (const hash of [art.image, art.token, ...(art.variants ?? [])]) if (hash) hashes.add(hash);
      }
    }
    if (records.length !== pkg.records || bytes !== pkg.bytes) throw new Error('Contagem ou tamanho de pacote incompatível.');
    for (const record of records) this.origins.set(record.definition, pkg.revision);
    return { entries: records, artwork, artworkByName, hashes };
  }
}
