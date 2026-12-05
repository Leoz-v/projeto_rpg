import { z } from 'zod';
import { AbilitySchema, ConditionSchema, DamageSchema, DamageTypeSchema, DiceSchema, IdSchema, SkillSchema, TextSchema } from './common';

/**
 * Perigos, ambiente, medo e estresse mental do SRD (glossário, pp. 176-191, e
 * Gameplay Toolbox, pp. 195-196; nota 0132). O mestre aplica pelo painel nos
 * tokens marcados e o Host rola. A Exaustão de algumas causas fica presa até
 * a causa acabar.
 */

/** As causas cuja Exaustão não sai no descanso longo até acabarem (beber, comer, voltar a respirar, o fim do contágio; nota 0133). */
export const ExhaustionCauseSchema = z.enum(['dehydration', 'malnutrition', 'suffocation', 'contagion']);
export type ExhaustionCause = z.infer<typeof ExhaustionCauseSchema>;

/** Os perigos que duram turnos, como estado no token: em chamas (1d4 de fogo no início do turno) e sufocando (Exaustão no fim do turno). */
export const OngoingHazardSchema = z.enum(['burning', 'suffocating']);
export type OngoingHazard = z.infer<typeof OngoingHazardSchema>;

export const HazardApplySchema = z.discriminatedUnion('kind', [
  /** Queda: 1d6 de concussão a cada 10 ft (máximo 20d6) e Caído se sofreu dano; na água, um teste de CD 15 corta o dano à metade. */
  z.strictObject({ kind: z.literal('fall'), waterCheck: z.strictObject({ dc: z.int().min(1).max(40), skills: z.array(SkillSchema).min(1).max(2) }) }),
  /** Uma salvaguarda: o dano, as condições e a Exaustão na falha. */
  z.strictObject({
    kind: z.literal('save'),
    ability: AbilitySchema,
    dc: z.int().min(1).max(40),
    /** A CD sobe tanto por repetição (o calor extremo: +1 por hora depois da primeira). */
    dcStep: z.int().min(1).max(5).optional(),
    damage: z.array(DamageSchema).default([]),
    onSuccess: z.enum(['half', 'none']).default('none'),
    conditions: z.array(ConditionSchema.exclude(['exhaustion'])).default([]),
    exhaustion: z.literal(true).optional(),
    cause: ExhaustionCauseSchema.optional(),
    /** Passa sozinho quem resiste ou é imune a este tipo de dano (o frio, o calor). */
    autoSucceedResistant: DamageTypeSchema.optional(),
    /** Não faz a salvaguarda quem tem deslocamento de natação (a água profunda). */
    skipSwimmers: z.literal(true).optional(),
    /** Desvantagem para quem veste armadura média ou pesada (o calor extremo). */
    armorDisadvantage: z.literal(true).optional(),
    /** O que a falha faz além disso, para a mesa (o medo que se repete no fim do turno). */
    failNote: TextSchema.optional(),
  }),
  /** Exaustão sem salvaguarda (a desidratação, a fome de cinco dias). */
  z.strictObject({ kind: z.literal('exhaustion'), cause: ExhaustionCauseSchema }),
  /** Começa um perigo que dura turnos. */
  z.strictObject({ kind: z.literal('ongoing'), state: OngoingHazardSchema }),
  /** Só o aviso na mesa, com uma rolagem opcional (a tolerância do gelo fino: 3d10 × 10 lb). */
  z.strictObject({ kind: z.literal('note'), roll: z.strictObject({ dice: DiceSchema, times: z.int().min(1).max(100), unit: TextSchema }).optional() }),
]);
export type HazardApply = z.infer<typeof HazardApplySchema>;

export const HazardSchema = z.strictObject({
  id: IdSchema,
  name: TextSchema,
  group: z.enum(['hazard', 'environment', 'fear', 'mental_stress', 'need']),
  /** De quanto em quanto tempo se repete (para a tela): "por hora", "por minuto", "por dia". */
  every: z.enum(['turn', 'minute', 'hour', 'day']).optional(),
  apply: HazardApplySchema,
  description: TextSchema,
});
export type Hazard = z.infer<typeof HazardSchema>;
