import type { Inventory } from 'rules-engine';
import type { SessionState } from '../../shared/protocol';

/** Use a visão filtrada de quem pede o download, ou o estado completo para recuperação. */
export function sessionAssets(state: SessionState, includeConcealedArtwork = true): Set<string> {
  const inventoryArt = (inventory: Inventory | undefined) => inventory ? [...inventory.items, ...(inventory.containers ?? []).flatMap(c => [c.shell, ...c.items])].filter(entry => includeConcealedArtwork || entry.identification?.identified !== false).map(entry => entry.appearance?.artwork) : [];
  const hashes = [
    ...Object.values(state.characters).flatMap(c => inventoryArt(c.inventory)),
    ...Object.values(state.tokens).flatMap(t => inventoryArt(t.npcInventory?.inventory)),
    ...Object.values(state.groups ?? {}).flatMap(g => inventoryArt(g.inventory)),
    ...Object.values(state.vehicles ?? {}).flatMap(v => inventoryArt(v.cargo)),
    ...Object.values(state.encounters ?? {}).flatMap(e => inventoryArt(e.inventory)),
    ...(state.compendiumPackages ?? []).flatMap(pkg => pkg.shards),
    ...Object.values(state.maps).flatMap(m => [
      m.background, m.scene3d, ...m.pins.map(p => p.content.kind === 'image' ? p.content.image : null),
    ]),
    ...Object.values(state.tokens).flatMap(t => [t.image, t.npcPortrait, t.miniature?.model]),
    ...Object.values(state.characters).map(c => c.portrait),
    ...Object.values(state.campaignSheets ?? {}).map(sheet => sheet.image),
    ...Object.values(state.storedNpcs ?? {}).flatMap(t => [t.image, t.npcPortrait, t.miniature?.model, ...inventoryArt(t.npcInventory?.inventory)]),
    ...Object.values(state.content ?? {}).map(record => record.artwork),
    ...Object.values(state.encounters ?? {}).flatMap(e => [e.image, ...(e.combatPlan?.events ?? []).map(event => event.image), ...(e.blueprint?.variants ?? []).flatMap(v => (v.combatPlan?.events ?? []).map(event => event.image))]),
    ...Object.keys(state.mapEffects?.sounds ?? {}),
    ...(state.combat?.combatants ?? []).map(c => c.event?.image),
  ];
  return new Set(hashes.filter((hash): hash is string => !!hash));
}
