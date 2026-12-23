import type { Dice } from '../schemas/common';
import type { InventoryEntry } from '../schemas/inventory';
import type { Coin } from '../schemas/item';
import type { RandomTable, RandomTableRow } from '../schemas/random-table';
import { type DiceRoll, rollDice, type Rng } from './dice';

/** Tabelas aleatórias (nota 0324): os limites do dado, os furos das faixas e a rolagem. */

/** Uma tabela pode mandar rolar em outra, ou nela mesma; daqui para a frente, o mestre decide. */
export const MAX_RANDOM_TABLE_DEPTH = 5;
export const MAX_RANDOM_TABLE_ROLLS = 40;

/** O menor e o maior total de uma expressão de dados. */
export function diceBounds(dice: Dice): { min: number; max: number } {
  let min = 0;
  let max = 0;
  for (const [, sign, count, sides] of dice.matchAll(/([+-]?)(\d+)(?:d(\d+))?/g)) {
    const low = Number(count);
    const high = low * Number(sides ?? 1);
    if (sign === '-') { min -= high; max -= low; } else { min += low; max += high; }
  }
  return { min, max };
}

export interface RandomTableRange { min: number; max: number }

/** Os totais que o dado dá e nenhuma linha cobre, e as linhas que o dado nunca alcança. */
export function randomTableCoverage(dice: Dice, rows: readonly RandomTableRange[]): { gaps: RandomTableRange[]; unreachable: RandomTableRange[] } {
  const bounds = diceBounds(dice);
  const gaps: RandomTableRange[] = [];
  let next = bounds.min;
  for (const row of [...rows].sort((a, b) => a.min - b.min)) {
    if (row.min > next && next <= bounds.max) gaps.push({ min: next, max: Math.min(row.min - 1, bounds.max) });
    next = Math.max(next, row.max + 1);
  }
  if (next <= bounds.max) gaps.push({ min: next, max: bounds.max });
  return { gaps, unreachable: rows.filter((row) => row.max < bounds.min || row.min > bounds.max).map(({ min, max }) => ({ min, max })) };
}

export type RolledTableResult =
  | { kind: 'text'; text: string }
  | { kind: 'creature'; name: string; monsterId?: string | undefined; count: number }
  /** `ref`: o item pronto para o inventário (`completeRolledItems`, nota 0328). */
  | { kind: 'item'; name: string; itemId?: string | undefined; variantId?: string | undefined; count: number; ref?: Pick<InventoryEntry, 'itemId' | 'variantId' | 'baseItemId' | 'spellId'> }
  | { kind: 'coins'; coin: Coin; amount: number }
  | { kind: 'table'; roll: RolledRandomTable }
  /** A outra tabela não existe mais, ou as rolagens encadeadas passaram do limite. */
  | { kind: 'unrolled'; reason: 'missing' | 'limit'; name?: string | undefined };

export interface RolledRandomTable {
  name: string;
  roll: DiceRoll;
  /** Ausente quando nenhuma linha cobre o total. */
  row?: RandomTableRow | undefined;
  results: RolledTableResult[];
}

/** Rola a tabela e tudo o que o resultado manda rolar: quantidades, moedas e outras tabelas. */
export function rollRandomTable(table: RandomTable, tableById: (id: string) => RandomTable | undefined, rng: Rng): RolledRandomTable {
  let rolls = 0;
  const amount = (dice: Dice): number => Math.max(0, rollDice(dice, rng).total);
  const run = (current: RandomTable, depth: number): RolledRandomTable => {
    rolls += 1;
    const roll = rollDice(current.dice, rng);
    const row = current.rows.find((each) => roll.total >= each.min && roll.total <= each.max);
    const results = (row?.results ?? []).flatMap((result): RolledTableResult[] => {
      switch (result.kind) {
        case 'text': return [result];
        case 'creature':
        case 'item': return [{ ...result, count: amount(result.count) }];
        case 'coins': return [{ kind: 'coins', coin: result.coin, amount: amount(result.amount) * (result.times ?? 1) }];
        case 'table': {
          const next = tableById(result.tableId);
          if (!next) return [{ kind: 'unrolled', reason: 'missing' }];
          const rolled: RolledTableResult[] = [];
          for (let left = amount(result.count); left > 0; left -= 1) {
            if (depth >= MAX_RANDOM_TABLE_DEPTH || rolls >= MAX_RANDOM_TABLE_ROLLS) {
              rolled.push({ kind: 'unrolled', reason: 'limit', name: next.name });
              break;
            }
            rolled.push({ kind: 'table', roll: run(next, depth + 1) });
          }
          return rolled;
        }
      }
    });
    return { name: current.name, roll, ...(row ? { row } : {}), results };
  };
  return run(table, 1);
}

/** Todas as criaturas da rolagem que o compêndio conhece, somadas por bloco, inclusive as das tabelas encadeadas. */
export function rolledCreatures(rolled: RolledRandomTable): { monsterId: string; count: number }[] {
  const total = new Map<string, number>();
  const visit = (results: readonly RolledTableResult[]): void => {
    for (const result of results) {
      if (result.kind === 'table') visit(result.roll.results);
      else if (result.kind === 'creature' && result.monsterId !== undefined && result.count > 0) total.set(result.monsterId, (total.get(result.monsterId) ?? 0) + result.count);
    }
  };
  visit(rolled.results);
  return [...total].map(([monsterId, count]) => ({ monsterId, count }));
}
