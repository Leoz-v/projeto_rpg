import type { Compendium } from '../srd';
import type { InventoryEntry } from '../schemas/inventory';
import type { Coin, Item, MagicItem } from '../schemas/item';
import type { Rng } from './dice';
import { baseItemOptions, inventoryEntryProblems } from './items';
import type { RolledRandomTable, RolledTableResult } from './random-tables';
import { scrollOf, scrollSpells } from './scrolls';

/** Tesouro (nota 0328): itens prontos para o inventário e o sorteio pelo nível do grupo. */
export type ItemRef = Pick<InventoryEntry, 'itemId' | 'variantId' | 'baseItemId' | 'spellId'>;
export interface TreasureItem extends ItemRef { quantity: number }
export type Purse = Record<Coin, number>;
export interface Treasure { coins: Purse; items: TreasureItem[] }

const emptyPurse = (): Purse => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 });
const pick = <T>(list: readonly T[], rng: Rng): T | undefined => (list.length > 0 ? list[rng.roll(list.length) - 1] : undefined);
/** O id de uma escolha; com uma opção só, não gasta um dado. */
const only = <T>(list: readonly T[], rng: Rng): T | undefined => (list.length === 1 ? list[0] : pick(list, rng));

/** Escolhe o que falta para o item entrar num inventário: a versão, o item base e a magia do pergaminho. `undefined` se ele não se guarda (serviço, navio) ou não existe. */
export function completeItem({ itemId, variantId }: { itemId: string; variantId?: string | undefined }, compendium: Compendium, rng: Rng): ItemRef | undefined {
  const item = compendium.items.find((each) => each.id === itemId);
  if (!item || (item.kind === 'gear' && (item.service || item.vehicle))) return undefined;
  const ref: ItemRef = { itemId };
  if (item.kind === 'magic_item') {
    if (item.variants.length > 0) {
      const variant = item.variants.find((each) => each.id === variantId) ?? only(item.variants, rng);
      if (variant) ref.variantId = variant.id;
    }
    const base = item.base && only(baseItemOptions(item, compendium), rng);
    if (base) ref.baseItemId = base.id;
    const scroll = scrollOf(item, ref.variantId);
    const spell = scroll && only(scrollSpells(scroll, compendium.spells), rng);
    if (spell) ref.spellId = spell.id;
  }
  return inventoryEntryProblems(ref, compendium).length === 0 ? ref : undefined;
}

/** "Weapon, +1 · Longsword", "Spell Scroll (Level 1) · Bless". */
export function itemRefName(ref: { [K in keyof ItemRef]: string | undefined }, itemById: (id: string) => Item | undefined, spellName: (id: string) => string | undefined): string {
  const item = ref.itemId === undefined ? undefined : itemById(ref.itemId);
  const variant = item?.kind === 'magic_item' ? item.variants.find((each) => each.id === ref.variantId) : undefined;
  const base = ref.baseItemId === undefined ? undefined : itemById(ref.baseItemId)?.name ?? ref.baseItemId;
  const spell = ref.spellId === undefined ? undefined : spellName(ref.spellId) ?? ref.spellId;
  return [variant?.name ?? item?.name ?? ref.itemId, base, spell].filter(Boolean).join(' · ');
}

/** Os itens de uma rolagem de tabela, inclusive os das tabelas citadas, com as escolhas feitas. O que não se guarda fica só com o nome. */
export function completeRolledItems(rolled: RolledRandomTable, compendium: Compendium, rng: Rng): RolledRandomTable {
  return { ...rolled, results: rolled.results.map((result): RolledTableResult => {
    if (result.kind === 'table') return { ...result, roll: completeRolledItems(result.roll, compendium, rng) };
    if (result.kind !== 'item' || result.itemId === undefined) return result;
    const ref = completeItem({ itemId: result.itemId, variantId: result.variantId }, compendium, rng);
    return ref ? { ...result, ref } : result;
  }) };
}

/** As moedas e os itens de uma rolagem, somados. Só entram os itens já completos. */
export function rolledTreasure(rolled: RolledRandomTable): Treasure {
  const coins = emptyPurse();
  const items = new Map<string, TreasureItem>();
  const visit = (results: readonly RolledTableResult[]): void => {
    for (const result of results) {
      if (result.kind === 'table') visit(result.roll.results);
      else if (result.kind === 'coins') coins[result.coin] += result.amount;
      else if (result.kind === 'item' && result.ref && result.count > 0) {
        const key = JSON.stringify([result.ref.itemId, result.ref.variantId, result.ref.baseItemId, result.ref.spellId]);
        items.set(key, { ...result.ref, quantity: (items.get(key)?.quantity ?? 0) + result.count });
      }
    }
  };
  visit(rolled.results);
  return { coins, items: [...items.values()] };
}

export const TREASURE_SIZES = ['pocket', 'small', 'large'] as const;
export type TreasureSize = (typeof TREASURE_SIZES)[number];
type Rarity = NonNullable<MagicItem['rarity']>;

/**
 * Os pesos são nossos: o SRD não tem tabelas de tesouro. Por faixa de nível
 * (1–4, 5–10, 11–16 e 17–20), as PO por personagem e a chance (em 100) de cada
 * raridade. Artefatos nunca saem: quem os põe na história é o mestre.
 */
const TIERS: readonly { until: number; gold: Record<TreasureSize, number>; rarity: readonly (readonly [Rarity, number])[] }[] = [
  { until: 4, gold: { pocket: 3, small: 20, large: 80 }, rarity: [['common', 45], ['uncommon', 50], ['rare', 5]] },
  { until: 10, gold: { pocket: 15, small: 120, large: 600 }, rarity: [['common', 15], ['uncommon', 50], ['rare', 32], ['very_rare', 3]] },
  { until: 16, gold: { pocket: 80, small: 800, large: 4000 }, rarity: [['uncommon', 25], ['rare', 50], ['very_rare', 23], ['legendary', 2]] },
  { until: 20, gold: { pocket: 300, small: 4000, large: 20_000 }, rarity: [['uncommon', 5], ['rare', 35], ['very_rare', 45], ['legendary', 15]] },
];

function magicItems(size: TreasureSize, rng: Rng): number {
  if (size === 'pocket') return rng.roll(10) === 1 ? 1 : 0;
  return size === 'small' ? (rng.roll(10) <= 6 ? 1 : 0) : rng.roll(4);
}

/** Sorteia moedas e itens mágicos pelo nível médio do grupo. */
export function generateTreasure(levels: readonly number[], size: TreasureSize, compendium: Compendium, rng: Rng): Treasure {
  const level = Math.max(1, Math.round(levels.reduce((sum, each) => sum + each, 0) / Math.max(1, levels.length)));
  const tier = TIERS.find((each) => level <= each.until) ?? TIERS[TIERS.length - 1];
  const coins = emptyPurse();
  if (!tier) return { coins, items: [] };
  // 2d6 em torno de 7: a maioria perto da média, com um golpe de sorte de vez em quando.
  const copper = Math.round((tier.gold[size] * Math.max(1, levels.length) * 100 * (rng.roll(6) + rng.roll(6))) / 7);
  if (level >= 11) coins.pp = Math.floor((copper * 0.4) / 1000);
  // Uma parte em prata e cobre, só onde ainda faz diferença.
  if (level <= 10) coins.sp = Math.floor((copper * 0.15) / 10);
  if (level <= 4) coins.cp = Math.floor(copper * 0.05);
  coins.gp = Math.floor((copper - coins.pp * 1000 - coins.sp * 10 - coins.cp) / 100);

  const pool = compendium.items.flatMap((item): { itemId: string; variantId: string | undefined; rarity: Rarity; consumable: boolean }[] => (item.kind !== 'magic_item' ? []
    : item.variants.length > 0 ? item.variants.map((variant) => ({ itemId: item.id, variantId: variant.id, rarity: variant.rarity, consumable: item.consumable }))
      : item.rarity ? [{ itemId: item.id, variantId: undefined, rarity: item.rarity, consumable: item.consumable }] : []));
  const items = new Map<string, TreasureItem>();
  for (let left = magicItems(size, rng); left > 0; left -= 1) {
    let chance = rng.roll(100);
    const rarity = tier.rarity.find(([, weight]) => (chance -= weight) <= 0)?.[0];
    const consumable = rng.roll(2) === 1;
    const fits = pool.filter((each) => each.rarity === rarity);
    const kind = fits.filter((each) => each.consumable === consumable);
    const chosen = pick(kind.length > 0 ? kind : fits, rng);
    const ref = chosen && completeItem(chosen, compendium, rng);
    if (!ref) continue;
    const key = JSON.stringify([ref.itemId, ref.variantId, ref.baseItemId, ref.spellId]);
    items.set(key, { ...ref, quantity: (items.get(key)?.quantity ?? 0) + 1 });
  }
  return { coins, items: [...items.values()] };
}
