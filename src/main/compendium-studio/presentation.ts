import type { CharacterSheetView, ItemSummary, MonsterBlockView, MonsterSummary, NpcDefenseView, SpellCatalogEntry, SpellPresentation } from '../../shared/ipc';
import type { ContentCatalog, ContentKind } from '../../shared/protocol/content';
import type { StudioArtwork } from '../../shared/protocol/studio-packages';

export type SpellPublicationLookup = (id: string) => string | undefined;
export type ArtworkLookup = (kind: ContentKind, id: string, name?: string) => StudioArtwork | undefined;
/** Explicit published campaign artwork takes priority over packaged defaults. */
export function campaignArtworkLookup(content: ContentCatalog | undefined, fallback: ArtworkLookup): ArtworkLookup {
  const images = new Map(Object.values(content ?? {}).flatMap(record => record.status === 'published' && record.artwork ? [[record.kind + ':' + record.definition.id, record.artwork] as const] : []));
  return (kind, id, name) => {
    const image = images.get(kind + ':' + id);
    const art = fallback(kind, id, name);
    return image ? { ...art, image } : art;
  };
}
export function artworkUrl(art: StudioArtwork | undefined): string | undefined {
  const hash = art?.image ?? art?.token ?? art?.variants?.[0];
  return hash ? 'vtt-asset://' + hash : undefined;
}
function spellArtwork(presentation: SpellPresentation | undefined, id: string, lookup: ArtworkLookup, name?: string, publicationOf?: SpellPublicationLookup): SpellPresentation | undefined {
  const image = artworkUrl(lookup('spell', id, name));
  const publication = publicationOf?.(id);
  return presentation ? { ...presentation, ...(image ? {image} : {}), ...(publication ? {publication} : {}) } : undefined;
}
export function decorateCharacterArtwork(view: CharacterSheetView, lookup: ArtworkLookup, publicationOf?: SpellPublicationLookup): CharacterSheetView {
  const spellDetails = view.spellDetails && Object.fromEntries(Object.entries(view.spellDetails).map(([id, spell]) => [
    id, spellArtwork(spell, id, lookup, view.names[id],publicationOf) ?? spell,
  ]));
  const inventoryDetails = view.inventoryDetails && Object.fromEntries(Object.entries(view.inventoryDetails).map(([id, item]) => {
    const image = item.image ?? artworkUrl(lookup('item', item.definition.id, item.definition.name))
      ?? (item.base ? artworkUrl(lookup('item', item.base.id, item.base.name)) : undefined);
    return [id, image ? { ...item, image } : item];
  }));
  const progressionSources = view.progressionSources?.map(source => {
    const image = artworkUrl(lookup(source.kind, source.id, source.name));
    return image ? { ...source, image } : source;
  });
  return { ...view, ...(spellDetails ? { spellDetails } : {}), ...(inventoryDetails ? { inventoryDetails } : {}), ...(progressionSources ? { progressionSources } : {}) };
}
export function decorateMonsterArtwork(block: MonsterBlockView | null, lookup: ArtworkLookup, publicationOf?: SpellPublicationLookup): MonsterBlockView | null {
  if (!block) return null;
  const art = lookup('creature', block.creature.id, block.creature.name);
  const portrait = art?.image;
  const tokenArtwork = art?.token ?? art?.variants?.[0];
  return {
    ...block, ...(portrait ? { artwork: portrait } : {}), ...(tokenArtwork ? { tokenArtwork } : {}),
    spells: block.spells.map(entry => {
      const presentation = spellArtwork(entry.presentation, entry.spellId, lookup, entry.name,publicationOf);
      return presentation ? { ...entry, presentation } : entry;
    }),
  };
}
export function decorateNpcDefenses(defenses: NpcDefenseView | null, lookup: ArtworkLookup, publicationOf?: SpellPublicationLookup): NpcDefenseView | null {
  const resolved = defenses?.resolved;
  if (!defenses || !resolved) return defenses;
  const block = decorateMonsterArtwork(resolved.block, lookup, publicationOf);
  return block ? { ...defenses, resolved: { ...resolved, block } } : defenses;
}
export function decorateSpellCatalog(entries: SpellCatalogEntry[], lookup: ArtworkLookup, publicationOf?: SpellPublicationLookup): SpellCatalogEntry[] {
  return entries.map(entry => {
    const presentation = spellArtwork(entry.presentation, entry.id, lookup, entry.name,publicationOf);
    return presentation ? { ...entry, presentation } : entry;
  });
}
export function decorateItems(entries: ItemSummary[], lookup: ArtworkLookup): ItemSummary[] {
  return entries.map(entry => {
    const image = artworkUrl(lookup('item', entry.id, entry.name));
    return image ? { ...entry, image } : entry;
  });
}
export function decorateMonsters(entries: MonsterSummary[], lookup: ArtworkLookup): MonsterSummary[] {
  return entries.map(entry => {
    const image = artworkUrl(lookup('creature', entry.id, entry.name));
    return image ? { ...entry, image } : entry;
  });
}
