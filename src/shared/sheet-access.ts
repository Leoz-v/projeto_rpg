import type { SessionState } from './protocol';

interface OwnedSheet {
  ownerId: string;
  editorIds?: readonly string[] | undefined;
  readerIds?: readonly string[] | undefined;
}

export function canUseSheet(sheet: OwnedSheet | undefined, playerId: string): boolean {
  return sheet?.ownerId === playerId || sheet?.editorIds?.includes(playerId) === true;
}

export function canReadSheet(sheet: OwnedSheet | undefined, playerId: string): boolean {
  return canUseSheet(sheet, playerId) || sheet?.readerIds?.includes(playerId) === true;
}

export function canReadNpc(token: { ownerIds: readonly string[]; readerIds?: readonly string[] | undefined }, playerId: string): boolean {
  return token.ownerIds.includes(playerId) || token.readerIds?.includes(playerId) === true;
}

/** Índice das referências que a pessoa já pode consultar, inclusive em recipientes. */
export function readableEquipment(state: SessionState, playerId: string) {
  const items = new Set<string>();
  const spells = new Set<string>();
  const inventory = (value: SessionState['characters'][string]['inventory'] | undefined) => {
    if (!value) return;
    for (const entry of [...value.items, ...(value.containers ?? []).flatMap(c => [c.shell, ...c.items])]) {
      if (entry.identification?.identified === false) continue;
      items.add(entry.itemId);
      if (entry.baseItemId) items.add(entry.baseItemId);
      if (entry.spellId) spells.add(entry.spellId);
    }
  };
  for (const pc of Object.values(state.characters)) if (canReadSheet(pc, playerId)) inventory(pc.inventory);
  for (const npc of [...Object.values(state.tokens), ...Object.values(state.storedNpcs ?? {})]) {
    if (!npc.hidden && npc.detectionLevel !== 'imprecise' && canReadNpc(npc, playerId)) inventory(npc.npcInventory?.inventory);
  }
  for (const sheet of Object.values(state.campaignSheets ?? {})) {
    if (canReadSheet(sheet, playerId)) (sheet.source.kind === 'item' ? items : spells).add(sheet.source.definition.id);
  }
  return { items, spells };
}
