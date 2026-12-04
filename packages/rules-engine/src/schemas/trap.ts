import { z } from 'zod';
import { AreaSchema } from './area';
import { AbilitySchema, ConditionSchema, DamageSchema, DiceSchema, FeetSchema, IdSchema, TextSchema } from './common';

/**
 * Armadilhas do SRD (pp. 199-201; nota 0128): o gatilho, a duração e o que a
 * armadilha faz em quem a dispara, com a escala por faixa de nível. O mestre
 * dispara pelo painel ou esconde a armadilha no mapa, que dispara quando um
 * token entra nela; o Host rola. Detectar e desarmar ficam no texto.
 */

/** O que a armadilha faz: a salvaguarda (sem ela, o dano entra direto), o dano, as vezes que ele entra e as condições na falha. */
export const TrapEffectSchema = z.strictObject({
  save: z.strictObject({ ability: AbilitySchema, dc: z.int().min(1).max(40) }).optional(),
  damage: z.array(DamageSchema).default([]),
  /** Quantas vezes o dano entra na falha (os dardos: 1d3). */
  hits: DiceSchema.optional(),
  onSuccess: z.enum(['half', 'none']).default('none'),
  conditions: z.array(ConditionSchema.exclude(['exhaustion'])).default([]),
  /** O que mais a falha faz, para a mesa (até escapar da rede). */
  failNote: TextSchema.optional(),
  /** A área do efeito, para o gabarito no mapa (o cone da estátua). */
  area: AreaSchema.optional(),
});
export type TrapEffect = z.infer<typeof TrapEffectSchema>;

/** Uma faixa de nível acima da base: o que muda (a CD, o dano, a área). */
export const TrapTierSchema = z.strictObject({
  levels: z.string().regex(/^\d{1,2}-\d{1,2}$/),
  dc: z.int().min(1).max(40).optional(),
  damage: z.array(DamageSchema).min(1).optional(),
  area: AreaSchema.optional(),
});
export type TrapTier = z.infer<typeof TrapTierSchema>;

export const TrapSchema = z.strictObject({
  id: IdSchema,
  name: TextSchema,
  /** Como o SRD a classifica: "Deadly Trap (Levels 1-4)". */
  severity: TextSchema,
  /** A faixa da base ("1-4"). */
  levels: z.string().regex(/^\d{1,2}-\d{1,2}$/),
  trigger: TextSchema,
  duration: TextSchema,
  /** Escondida no mapa: o efeito vale para quem entrou (`creature`) ou para todos na área dela (`area`). */
  targets: z.enum(['creature', 'area']),
  /** O lado da área escondida, em pés (a placa de pressão, a rede de 10 ft). */
  size: FeetSchema.positive(),
  /** Volta a valer depois de disparar (a estátua, os dardos); sem isso, fica inerte. */
  resets: z.literal(true).optional(),
  /** Escondida, só avisa a mesa ao disparar (a pedra que rola: o mestre conduz; o efeito vale pelo painel). */
  notice: z.literal(true).optional(),
  effect: TrapEffectSchema.optional(),
  tiers: z.array(TrapTierSchema).max(3).default([]),
  description: TextSchema,
});
export type Trap = z.infer<typeof TrapSchema>;
