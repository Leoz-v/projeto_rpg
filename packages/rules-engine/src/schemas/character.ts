import { z } from 'zod';
import { type AbilityScores, AbilitySchema, AbilityScoresSchema, ABILITIES, IdSchema, SizeSchema, SkillSchema, TextSchema } from './common';
import { EffectSchema } from './effect';

/**
 * Personagem = lista ordenada de escolhas de construção. Nada aqui é valor
 * final: a ficha é sempre calculada pelo motor a partir destes dados, do
 * inventário e dos ajustes do mestre.
 *
 * O schema valida a estrutura. Se a construção está completa (sem escolhas
 * pendentes) e se cada escolha é permitida pela fonte, quem decide é o motor.
 */

// --- Valores base dos atributos --------------------------------------------

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

/** Custo de cada valor na compra de pontos (SRD 5.2.1). Orçamento: 27. */
export const POINT_BUY_COST: Readonly<Record<number, number>> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
export const POINT_BUY_BUDGET = 27;
export const POINT_BUY_MIN = 8;
export const POINT_BUY_MAX = 15;

/** Pontos gastos na compra de pontos, ou `undefined` se algum valor está fora de 8 a 15. */
export function pointBuySpent(scores: AbilityScores): number | undefined {
  let spent = 0;
  for (const a of ABILITIES) {
    const cost = POINT_BUY_COST[scores[a]];
    if (cost === undefined) return undefined;
    spent += cost;
  }
  return spent;
}
/** Geração aleatória: seis valores, cada um 4d6 descartando o menor (SRD 5.2.1 p. 20). */
export const ABILITY_ROLL_SETS = 6;

export const AbilityScoreMethodSchema = z.enum(['standard_array', 'point_buy', 'rolled', 'manual']);

export const BaseScoresSchema = z
  .strictObject({ method: AbilityScoreMethodSchema, scores: AbilityScoresSchema })
  .superRefine(({ method, scores }, ctx) => {
    const values = ABILITIES.map((a) => scores[a]);
    if (method === 'standard_array') {
      const sorted = [...values].sort((a, b) => b - a);
      if (sorted.some((v, i) => v !== STANDARD_ARRAY[i])) {
        ctx.addIssue({ code: 'custom', path: ['scores'], message: 'valores não correspondem ao conjunto padrão' });
      }
    } else if (method === 'point_buy') {
      const spent = pointBuySpent(scores);
      if (spent === undefined) {
        ctx.addIssue({ code: 'custom', path: ['scores'], message: 'compra de pontos aceita só valores de 8 a 15' });
      } else if (spent > POINT_BUY_BUDGET) {
        ctx.addIssue({ code: 'custom', path: ['scores'], message: `compra de pontos acima de ${POINT_BUY_BUDGET}` });
      }
    } else if (method === 'rolled' && values.some((v) => v < 3 || v > 18)) {
      ctx.addIssue({ code: 'custom', path: ['scores'], message: 'valores rolados vão de 3 a 18' });
    }
  });
export type BaseScores = z.infer<typeof BaseScoresSchema>;

// --- Seleções de escolhas pendentes ----------------------------------------

/**
 * Fonte que declarou a escolha. Escolhas de dentro de uma opção pertencem à
 * fonte da opção; `creation` são as regras de criação de personagem.
 */
export const SourceKindSchema = z.enum(['species', 'background', 'class', 'subclass', 'feat', 'creation']);

/** Resolução de uma escolha declarada por uma fonte (`Grant` do tipo `choice`). */
export const SelectionSchema = z.strictObject({
  source: z.strictObject({ kind: SourceKindSchema, id: IdSchema }),
  choiceId: IdSchema,
  /** Ids escolhidos. Em `ability_score`, repetir um atributo = aumento de +2. */
  picks: z.array(IdSchema).min(1),
});
export type Selection = z.infer<typeof SelectionSchema>;

const selections = z
  .array(SelectionSchema)
  .default([])
  .refine((list) => new Set(list.map((s) => `${s.source.kind}:${s.source.id}:${s.choiceId}`)).size === list.length, {
    message: 'escolha resolvida mais de uma vez no mesmo passo',
  });

// --- Passos de construção ---------------------------------------------------

/** Aumentos do antecedente: +2/+1 em dois atributos ou +1 em três. */
export const BackgroundIncreasesSchema = z
  .partialRecord(AbilitySchema, z.union([z.literal(1), z.literal(2)]))
  .refine(
    (inc) => {
      const v = Object.values(inc).sort();
      return (v.length === 2 && v[0] === 1 && v[1] === 2) || (v.length === 3 && v.every((x) => x === 1));
    },
    { message: 'aumentos do antecedente devem ser +2/+1 ou +1/+1/+1' },
  );

/** O id do antecedente próprio no passo (nota 0131): o que ele concede vem em `custom`. */
export const CUSTOM_BACKGROUND_ID = 'custom';

/**
 * Antecedente próprio (SRD 5.2.1, "Creating a Background"; nota 0131): três
 * atributos, um talento de Origem, duas perícias e uma ferramenta. O
 * equipamento de 50 PO entra pelo inventário.
 */
export const CustomBackgroundSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  abilityOptions: z.tuple([AbilitySchema, AbilitySchema, AbilitySchema]).refine((a) => new Set(a).size === 3, { message: 'atributos repetidos' }),
  featId: IdSchema,
  skills: z.tuple([SkillSchema, SkillSchema]).refine(([a, b]) => a !== b, { message: 'perícias repetidas' }),
  toolId: IdSchema,
});
export type CustomBackground = z.infer<typeof CustomBackgroundSchema>;

/**
 * Cada passo resolve as escolhas que ficam pendentes nele, de qualquer fonte
 * (ex.: um `class_level` resolve as escolhas da classe naquele nível e as da
 * espécie, do antecedente e dos talentos naquele nível de personagem).
 */
export const BuildStepSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('species'),
    speciesId: IdSchema,
    /** Tamanho escolhido, quando a espécie permite mais de um. */
    size: SizeSchema.optional(),
    selections,
  }),
  z.strictObject({
    kind: z.literal('background'),
    backgroundId: IdSchema,
    abilityIncreases: BackgroundIncreasesSchema,
    /** O antecedente próprio (nota 0131), com `backgroundId` `custom`. */
    custom: CustomBackgroundSchema.optional(),
    selections,
  }),
  z.strictObject({ kind: z.literal('class_level'), classId: IdSchema, selections }),
]);
export type BuildStep = z.infer<typeof BuildStepSchema>;

export const MAX_CHARACTER_LEVEL = 20;

export const CharacterSchema = z.strictObject({
  id: IdSchema,
  name: TextSchema,
  baseScores: BaseScoresSchema,
  steps: z
    .array(BuildStepSchema)
    .refine((s) => s.filter((x) => x.kind === 'species').length <= 1, { message: 'mais de uma espécie' })
    .refine((s) => s.filter((x) => x.kind === 'background').length <= 1, { message: 'mais de um antecedente' })
    .refine((s) => s.filter((x) => x.kind === 'class_level').length <= MAX_CHARACTER_LEVEL, {
      message: `mais de ${MAX_CHARACTER_LEVEL} níveis`,
    }),
});
export type Character = z.infer<typeof CharacterSchema>;
export type CharacterInput = z.input<typeof CharacterSchema>;

// --- Ajustes do mestre ------------------------------------------------------

/** Camada de efeitos por cima do cálculo base (bênçãos, maldições, itens caseiros). */
export const GmAdjustmentSchema = z.strictObject({
  id: IdSchema,
  name: TextSchema,
  effects: z.array(EffectSchema).min(1),
  /** Entrada do inventário a que os efeitos pertencem (magia numa arma; nota 0063). */
  weapon: z.string().min(1).optional(),
});
export type GmAdjustment = z.infer<typeof GmAdjustmentSchema>;
