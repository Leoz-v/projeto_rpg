import type { Creature } from '../schemas/creature';
import type { InventoryEntry } from '../schemas/inventory';
import type { Item, Weapon } from '../schemas/item';
import { homebrewMagicEquipment } from '../schemas/homebrew-magic-equipment';
import { abilityModifier, monsterProficiencyBonus } from './math';
import { addFlat } from './spells';
import { fitsBase } from './items';

export type NpcWeaponAttack = Extract<Creature['actions'][number], { kind: 'attack' }>;

/** Armas comuns; maestria e efeitos mágicos não são inferidos do bloco. */
export function npcWeaponSupported(item: Item): item is Weapon {
  return item.kind === 'weapon' && item.effects.length === 0 && (item.attackKind === 'melee' || (item.range !== undefined && (item.ammunition !== undefined || item.properties.includes('thrown'))));
}

export interface NpcWeaponDefinition {
  weapon: Weapon;
  name: string;
  attackBonus: number;
  damageBonus: number;
  extraDamage: Weapon['damage'][];
  attunement: boolean;
  manual: boolean;
}

/** Subconjunto explícito: não presumir que uma arma especial funciona como a arma base.
 * As regras de ativação/retorno, maldições, cargas e efeitos condicionais precisam de suporte próprio.
 */
const SIMPLE_MAGIC_WEAPONS = new Set(['weapon_plus', 'vicious_weapon', 'frost_brand']);

export function npcWeaponDefinition(entry: Pick<InventoryEntry, 'itemId' | 'baseItemId' | 'variantId' | 'spellId'>, item: Item, lookup: (id: string) => Item | undefined): NpcWeaponDefinition | undefined {
  if (entry.itemId !== item.id || entry.spellId !== undefined) return undefined;
  if (npcWeaponSupported(item)) {
    if (entry.baseItemId !== undefined || entry.variantId !== undefined) return undefined;
    return { weapon: item, name: item.name, attackBonus: 0, damageBonus: 0, extraDamage: [], attunement: false, manual: false };
  }
  if (item.kind !== 'magic_item' || !(SIMPLE_MAGIC_WEAPONS.has(item.id) || (item.id.startsWith('homebrew_') && homebrewMagicEquipment(item))) || item.base?.kind !== 'weapon' || item.consumable || item.charges || item.use || item.casting || item.summon) return undefined;
  if (item.attunement && (item.attunement.by || item.attunement.classes.length || item.attunement.spellcaster)) return undefined;
  const baseId = entry.baseItemId ?? (item.base.ids.length === 1 ? item.base.ids[0] : undefined);
  const physical = baseId === undefined ? undefined : lookup(baseId);
  if (!physical || !npcWeaponSupported(physical) || !fitsBase(item, physical)) return undefined;
  const variant = item.variants.find(v => v.id === entry.variantId);
  if ((item.variants.length > 0 && !variant) || (entry.variantId !== undefined && !variant) || variant?.use || variant?.summon || variant?.scroll) return undefined;
  const result: NpcWeaponDefinition = { weapon: physical, name: (variant?.name ?? item.name) + ' (' + physical.name + ')', attackBonus: 0, damageBonus: 0, extraDamage: [], attunement: item.attunement !== undefined, manual: item.id === 'frost_brand' };
  for (const effect of [...item.effects, ...(variant?.effects ?? [])]) {
    if (effect.when !== undefined || ('note' in effect && effect.note !== undefined)) return undefined;
    if (effect.type === 'flat_bonus' && typeof effect.value === 'number') {
      if (effect.target === 'attack.weapon') result.attackBonus += effect.value;
      else if (effect.target === 'damage.weapon') result.damageBonus += effect.value;
      else return undefined;
    } else if (effect.type === 'extra_damage' && effect.scope === 'weapon') {
      result.extraDamage.push({ dice: effect.dice, type: effect.damageType ?? physical.damage.type });
    } else if (item.id === 'frost_brand' && effect.type === 'resistance') {
      result.manual = true;
    } else return undefined;
  }
  return result;
}

export function npcWeaponAttack(creature: Creature, entry: InventoryEntry, item: Item, proficient: boolean, twoHanded: boolean, mode?: 'melee' | 'ranged', lookup: (id: string) => Item | undefined = () => undefined): NpcWeaponAttack | undefined {
  const definition = npcWeaponDefinition(entry, item, lookup);
  if (!definition || !entry.equipped || entry.quantity !== 1 || entry.attuned !== definition.attunement || entry.pact) return undefined;
  const weapon = definition.weapon;
  if (twoHanded && !weapon.versatileDice) return undefined;
  const kind = mode ?? weapon.attackKind;
  if (kind === 'melee' && weapon.attackKind !== 'melee') return undefined;
  if (kind === 'ranged' && (!weapon.range || (weapon.attackKind !== 'ranged' && !weapon.properties.includes('thrown')) || twoHanded)) return undefined;
  const str = abilityModifier(creature.abilities.str);
  const dex = abilityModifier(creature.abilities.dex);
  const modifier = weapon.properties.includes('finesse') ? Math.max(str, dex) : weapon.attackKind === 'ranged' ? dex : str;
  const proficiency = proficient ? monsterProficiencyBonus(creature.cr) : 0;
  return {
    id: 'npc_inventory_weapon', name: definition.name, activation: 'action', kind: 'attack', attackKind: kind,
    toHit: modifier + proficiency + definition.attackBonus,
    ...(kind === 'melee' ? { reach: weapon.properties.includes('reach') ? 10 : 5 } : weapon.range ? { range: weapon.range.normal, longRange: weapon.range.long } : {}),
    damage: [{ ...weapon.damage, dice: addFlat(twoHanded && weapon.versatileDice ? weapon.versatileDice : weapon.damage.dice, modifier + definition.damageBonus) }, ...definition.extraDamage],
    onHitConditions: [], imposes: [],
  };
}
