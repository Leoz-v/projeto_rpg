import type { Ability } from '../schemas/common';
import type { Creature } from '../schemas/creature';
import type { InventoryEntry } from '../schemas/inventory';
import type { Item } from '../schemas/item';
import type { Spell } from '../schemas/spell';
import { abilityModifier } from './math';
import { scrollOf } from './scrolls';

/** A lista de classe de um NPC não é inferida pelo bloco; o mestre confirma a elegibilidade. */
export interface NpcScrollPermission {
  instanceId: string;
  ability: Ability;
  maxLevel: number;
}

export function npcScrollReading(creature: Creature, entry: InventoryEntry, item: Item | undefined, spell: Spell | undefined, permission: NpcScrollPermission | undefined) {
  const scroll = scrollOf(item, entry.variantId);
  if (!scroll || !spell || entry.spellId !== spell.id || scroll.level !== spell.level || !permission || permission.instanceId !== entry.instanceId || entry.pact || entry.baseItemId !== undefined) return undefined;
  if (!Number.isInteger(permission.maxLevel) || permission.maxLevel < 0 || permission.maxLevel > 9) return undefined;
  return {
    ability: permission.ability,
    modifier: abilityModifier(creature.abilities[permission.ability]),
    saveDc: entry.scribed?.saveDc ?? scroll.saveDc,
    attackBonus: entry.scribed?.attackBonus ?? scroll.attackBonus,
    ...(spell.level > permission.maxLevel ? { checkDc: 10 + spell.level } : {}),
  };
}
