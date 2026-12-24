import { chargedItem, scrollOf, type Compendium } from 'rules-engine';
import type { EncounterInventorySnapshot, EncounterInventoryRow, TableView } from '../shared/ipc';
import { inventoryBaseDefinitionId } from '../shared/inventory-definition-prose';
import { artworkUrl, type ArtworkLookup } from './compendium-studio/presentation';
import { groupInventoryView } from './group-inventory';

/** The authorized local snapshot uses the same stock resolver as group inventories.
 * No synthetic actor, equipped effects or character proficiency are invented. */
export function encounterInventorySnapshot(view: TableView, id: string, compendium: Compendium, artwork: ArtworkLookup): EncounterInventorySnapshot | null {
  const encounter = view.info.role === 'gm' ? view.state.encounters?.[id] : undefined;
  if (!encounter) return null;
  const stock = groupInventoryView(encounter, compendium);
  const definitions = new Map(compendium.items.map(item => [item.id, item]));
  const entries = new Map(encounter.inventory.items.map(entry => [entry.instanceId, entry]));
  const spells = new Map(compendium.spells.map(spell => [spell.id, spell.name]));
  const items = stock.items.flatMap((row): EncounterInventoryRow[] => {
    const entry = entries.get(row.id);
    if (!entry) return [];
    const definition = row.kind ? definitions.get(entry.itemId) : undefined;
    const baseId = definition && inventoryBaseDefinitionId(definition, entry.baseItemId);
    const base = baseId ? definitions.get(baseId) : undefined;
    const image = entry.appearance?.artwork ? `vtt-asset://${entry.appearance.artwork}` : definition && (artworkUrl(artwork('item', definition.id)) ?? (base && artworkUrl(artwork('item', base.id))));
    const charged = chargedItem(definition);
    const scroll = scrollOf(definition, entry.variantId);
    return [{ ...row,
      line: { instanceId: entry.instanceId, itemId: entry.itemId, name: row.name, quantity: entry.quantity, kind: base?.kind ?? definition?.kind,
        ...(row.weight === undefined ? {} : { unitWeight: row.weight, totalWeight: row.weight * entry.quantity }),
        active: false, equipped: false, attuned: false, requiresAttunement: definition?.activation === 'attuned' || (definition?.kind === 'magic_item' && definition.attunement !== undefined),
        ...(row.uses && charged ? { charges: { max: row.uses.max, available: row.uses.value, regain: charged.regain, spells: [] } } : {}),
        ...(scroll ? { scroll: { spell: entry.spellId ? spells.get(entry.spellId) ?? entry.spellId : null } } : {}) },
      ...(definition ? { detail: { definition, ...(entry.appearance?.description === undefined ? {} : { copyDescription: entry.appearance.description }), ...(base ? { base } : {}), ...(image ? { image } : {}), ...(entry.variantId ? { variantId: entry.variantId } : {}) } } : {}),
    }];
  });
  return { campaignId: view.state.campaign.id, playerId: view.info.playerId, encounterId: id, revision: encounter.revision, items };
}
