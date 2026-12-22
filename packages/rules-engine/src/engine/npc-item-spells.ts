import type { Creature } from '../schemas/creature';
import type { Item, MagicItem } from '../schemas/item';
import type { InventoryEntry } from '../schemas/inventory';
import { type ItemCaster, itemMagicProblems, itemSpellCosts, itemSpellLevel } from './item-charges';
import { spellcastingOf } from './monster-spells';
import { monsterProficiencyBonus } from './math';

type CastingItem = MagicItem & { casting: NonNullable<MagicItem['casting']> };

/** Não inferir elegibilidade por classe, variante ou arma base de um bloco. Spellcaster exige Spellcasting publicado. */
export function npcItemCastingSupported(item: Item): item is CastingItem {
  return item.kind === 'magic_item' && !!item.casting && !item.base && item.variants.length === 0
    && (!item.attunement || (!item.attunement.classes.length && (!item.attunement.by || (item.attunement.spellcaster && item.attunement.by === 'by a Spellcaster'))))
    && !(item.consumable && item.charges);
}

export function npcItemCastingProblems(item: CastingItem, entry: InventoryEntry, creature?: Creature): string[] {
  if (entry.baseItemId !== undefined || entry.variantId !== undefined || entry.spellId !== undefined || entry.pact || (item.charges && entry.quantity !== 1)) return ['Instância de item inválida para conjuração'];
  if (item.attunement?.spellcaster && (!creature || !spellcastingOf(creature))) return ['O item exige conjurador com Spellcasting no bloco'];
  return itemMagicProblems(item, entry);
}

export function npcItemCaster(creature: Creature, item: CastingItem): ItemCaster {
  const proficiency = monsterProficiencyBonus(creature.cr);
  const own: ItemCaster = spellcastingOf(creature) ?? { ability: 'int', modifier: 0, saveDc: 8 + proficiency, attackBonus: proficiency };
  return { ...own, saveDc: item.casting.saveDc ?? own.saveDc, attackBonus: item.casting.attackBonus ?? own.attackBonus };
}

export function npcItemSpellChoices(item: CastingItem, spellId: string, baseLevel: number): { charges: number; level: number }[] {
  const known = item.casting.spells.find(s => s.spellId === spellId);
  if (!known) return [];
  return itemSpellCosts(known).flatMap(charges => {
    const level = itemSpellLevel(known, baseLevel, charges);
    return charges <= (item.charges?.max ?? 0) && level >= baseLevel && level <= 9 ? [{ charges, level }] : [];
  });
}
