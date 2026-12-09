import type { Creature } from '../schemas/creature';
import type { InventoryEntry } from '../schemas/inventory';
import type { Item, Weapon } from '../schemas/item';
import { abilityModifier } from './math';
import { addFlat } from './spells';

export type NpcWeaponAttack = Extract<Creature['actions'][number], { kind: 'attack' }>;

/** Armas comuns corpo a corpo. Maestria, arremesso e efeitos mágicos não são inferidos do bloco. */
export function npcWeaponSupported(item: Item): item is Weapon {
  return item.kind === 'weapon' && item.attackKind === 'melee' && !item.ammunition && item.effects.length === 0;
}

export function npcWeaponAttack(creature: Creature, entry: InventoryEntry, item: Item, proficient: boolean, twoHanded: boolean): NpcWeaponAttack | undefined {
  if (!npcWeaponSupported(item) || !entry.equipped || entry.quantity !== 1 || entry.attuned || entry.pact || (twoHanded && !item.versatileDice)) return undefined;
  if (entry.baseItemId !== undefined || entry.variantId !== undefined || entry.spellId !== undefined) return undefined;
  const str = abilityModifier(creature.abilities.str);
  const dex = abilityModifier(creature.abilities.dex);
  const modifier = item.properties.includes('finesse') ? Math.max(str, dex) : str;
  const proficiency = proficient ? 2 + Math.floor((Math.max(1, creature.cr) - 1) / 4) : 0;
  return {
    id: 'npc_inventory_weapon', name: item.name, activation: 'action', kind: 'attack', attackKind: 'melee',
    toHit: modifier + proficiency, reach: item.properties.includes('reach') ? 10 : 5,
    damage: [{ ...item.damage, dice: addFlat(twoHanded && item.versatileDice ? item.versatileDice : item.damage.dice, modifier) }],
    onHitConditions: [], imposes: [],
  };
}
