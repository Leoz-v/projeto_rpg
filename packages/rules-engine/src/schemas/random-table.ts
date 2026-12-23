import { z } from 'zod';
import { DiceSchema, IdSchema } from './common';
import { CoinSchema } from './item';

/**
 * Tabelas aleatórias da campanha (nota 0324): um dado, faixas e o que cada
 * faixa dá. Só dados declarativos; quem rola é o Host.
 */
export const MAX_RANDOM_TABLE_ROWS = 200;
export const MAX_RANDOM_TABLE_RESULTS = 8;

/** Cada termo com até 20 dados e no máximo 1.000 fixos: a tabela não trava o Host. */
export const RandomTableDiceSchema = DiceSchema.max(40).refine(
  (dice) => [...dice.matchAll(/(\d+)(d\d+)?/g)].every(([, n, die]) => (die === undefined ? Number(n) <= 1000 : Number(n) >= 1 && Number(n) <= 20)),
  'use até 20 dados por termo e números fixos até 1.000',
);

/** O nome fica guardado: um resultado fora do compêndio (sem id) ainda se lê, como texto. */
const NamedSchema = z.string().trim().min(1).max(100);

export const RandomTableResultSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('text'), text: z.string().trim().min(1).max(1000) }),
  z.strictObject({ kind: z.literal('creature'), name: NamedSchema, monsterId: IdSchema.optional(), count: RandomTableDiceSchema }),
  z.strictObject({ kind: z.literal('item'), name: NamedSchema, itemId: IdSchema.optional(), variantId: IdSchema.optional(), count: RandomTableDiceSchema }),
  /** `times` é o multiplicador dos livros: `2d6 × 10 PO`. */
  z.strictObject({ kind: z.literal('coins'), coin: CoinSchema, amount: RandomTableDiceSchema, times: z.int().min(2).max(10_000).optional() }),
  z.strictObject({ kind: z.literal('table'), tableId: z.uuid(), count: RandomTableDiceSchema }),
]);
export type RandomTableResult = z.infer<typeof RandomTableResultSchema>;

const RowSchema = z.strictObject({
  min: z.int().min(0).max(100_000),
  max: z.int().min(0).max(100_000),
  results: z.array(RandomTableResultSchema).min(1).max(MAX_RANDOM_TABLE_RESULTS),
}).refine((row) => row.min <= row.max, 'a faixa começa depois de terminar');
export type RandomTableRow = z.infer<typeof RowSchema>;

/** Onde a tabela serve (nota 0326): marcação do mestre, só para filtrar. */
export const ENVIRONMENTS = ['arctic', 'coast', 'desert', 'forest', 'grassland', 'hill', 'mountain', 'swamp', 'underground', 'underwater', 'ruins', 'road', 'urban', 'planar'] as const;
export const EnvironmentSchema = z.enum(ENVIRONMENTS);
export type Environment = z.infer<typeof EnvironmentSchema>;

export const RandomTableSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  dice: RandomTableDiceSchema.refine((dice) => dice.includes('d'), 'a tabela precisa de um dado'),
  rows: z.array(RowSchema).min(1).max(MAX_RANDOM_TABLE_ROWS).refine((rows) => {
    const sorted = [...rows].sort((a, b) => a.min - b.min);
    return sorted.every((row, i) => i === 0 || row.min > (sorted[i - 1]?.max ?? -1));
  }, 'duas faixas da tabela se sobrepõem'),
  environments: z.array(EnvironmentSchema).min(1).max(ENVIRONMENTS.length).refine((list) => new Set(list).size === list.length, 'ambiente repetido').optional(),
  /** Os níveis de personagem para os quais a tabela foi pensada. */
  levels: z.strictObject({ min: z.int().min(1).max(20), max: z.int().min(1).max(20) }).refine((levels) => levels.min <= levels.max, 'os níveis começam depois de terminar').optional(),
});
export type RandomTable = z.infer<typeof RandomTableSchema>;
