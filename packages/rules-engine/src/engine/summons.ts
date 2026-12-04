import type { DamageType, Size } from '../schemas/common';
import type { InventoryEntry } from '../schemas/inventory';
import type { Item } from '../schemas/item';
import type { Summon } from '../schemas/summon';
import type { Creature } from '../schemas/creature';

/**
 * Invocar criaturas (nota 0119): quais criaturas a invocação oferece no
 * círculo usado e quantas, e se as escolhidas cabem. Quem põe os tokens no
 * mapa e os tira é o Host.
 */

/** Uma criatura à escolha, com quantas cabem no círculo usado. */
export interface SummonChoice {
  monsterId: string;
  count: number;
}

/**
 * As criaturas no círculo `slotLevel` (o do espaço gasto; ausente num item),
 * a partir do círculo da magia `spellLevel`: `perSlot` a mais por círculo
 * acima do `minSlot` da opção (ou do da magia). As de `minSlot` acima do
 * círculo usado ficam de fora.
 */
export function summonChoices(summon: Summon, slotLevel?: number, spellLevel?: number): SummonChoice[] {
  return summon.options
    .filter((o) => o.minSlot === undefined || (slotLevel ?? 0) >= o.minSlot)
    .map((o) => {
      const from = o.minSlot ?? spellLevel;
      const extra = o.perSlot !== undefined && slotLevel !== undefined && from !== undefined ? o.perSlot * Math.max(0, slotLevel - from) : 0;
      return { monsterId: o.monsterId, count: o.count + extra };
    });
}

/**
 * Confere as criaturas escolhidas (uma por token): todas entre as opções e,
 * somadas, até a menor quantidade das opções usadas (Create Undead no 8º
 * círculo: cinco Ghouls, ou dois entre Ghasts e Wights).
 */
export function checkSummonPicks(choices: readonly SummonChoice[], picks: readonly string[]): { ok: true } | { ok: false; error: string } {
  if (picks.length === 0) return { ok: false, error: 'Escolha ao menos uma criatura' };
  const used = new Set(picks);
  let limit = Infinity;
  for (const id of used) {
    const choice = choices.find((c) => c.monsterId === id);
    if (!choice) return { ok: false, error: 'Criatura fora das opções desta invocação' };
    limit = Math.min(limit, choice.count);
  }
  if (picks.length > limit) return { ok: false, error: `No máximo ${limit} criatura(s) com estas escolhas` };
  return { ok: true };
}

/** A invocação como a mesa mostra: as criaturas com nome, tamanho e quantas cabem. */
export interface SummonView {
  options: { monsterId: string; name: string; size: Size; count: number }[];
  random?: true | undefined;
  range: number;
  initiative: Summon['initiative'];
  vanish?: true | undefined;
  concentration?: true | undefined;
  unique?: true | undefined;
  duration?: string | undefined;
  withSummoner?: true | undefined;
  maxActive?: number | undefined;
  note?: string | undefined;
  /** O bloco dentro da magia (nota 0126): as variantes, quantas criaturas e as Resistências para escolher. */
  block?: SpellBlockView | undefined;
}

/** O bloco da magia como a mesa escolhe: as variantes com o tamanho e o peso. */
export interface SpellBlockView {
  name: string;
  size: Size;
  variants: { id: string; name: string; size: Size; weight: number }[];
  count: number | 'ability_modifier';
  sharedResistances?: DamageType[] | undefined;
  lifeBond?: true | undefined;
}

/** A invocação no círculo usado, com o nome e o tamanho de cada criatura (o primeiro do bloco). */
export function summonView(summon: Summon, creatureOf: (id: string) => Pick<Creature, 'name' | 'size'> | undefined, slotLevel?: number, spellLevel?: number): SummonView {
  return {
    options: summonChoices(summon, slotLevel, spellLevel).flatMap((c) => {
      const creature = creatureOf(c.monsterId);
      const size = creature?.size[0];
      return creature && size ? [{ monsterId: c.monsterId, name: creature.name, size, count: c.count }] : [];
    }),
    ...(summon.random ? { random: true as const } : {}),
    range: summon.range,
    initiative: summon.initiative,
    ...(summon.vanish ? { vanish: true as const } : {}),
    ...(summon.concentration ? { concentration: true as const } : {}),
    ...(summon.unique ? { unique: true as const } : {}),
    ...(summon.duration !== undefined ? { duration: summon.duration } : {}),
    ...(summon.withSummoner ? { withSummoner: true as const } : {}),
    ...(summon.maxActive !== undefined ? { maxActive: summon.maxActive } : {}),
    ...(summon.note !== undefined ? { note: summon.note } : {}),
    ...(summon.block
      ? {
          block: {
            name: summon.block.name,
            size: summon.block.size,
            variants: summon.block.variants.map((v) => ({ id: v.id, name: v.name, size: v.size ?? summon.block?.size ?? 'medium', weight: v.weight })),
            count: summon.block.count,
            ...(summon.block.sharedResistance ? { sharedResistances: summon.block.effects.flatMap((e) => (e.type === 'resistance' ? [e.damageType] : [])) } : {}),
            ...(summon.block.lifeBond ? { lifeBond: true as const } : {}),
          },
        }
      : {}),
  };
}

/** A invocação do item: a da variante (cada Figurine), ou a do próprio item. */
export function itemSummon(item: Item, variantId: InventoryEntry['variantId']): Summon | undefined {
  if (item.kind !== 'magic_item') return undefined;
  return item.variants.find((v) => v.id === variantId)?.summon ?? item.summon;
}
