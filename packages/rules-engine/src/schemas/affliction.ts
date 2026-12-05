import { z } from 'zod';
import { AbilitySchema, ConditionSchema, DamageSchema, DamageTypeSchema, DiceSchema, IdSchema, TextSchema } from './common';

/**
 * Maldições e contágios mágicos do SRD (Gameplay Toolbox, pp. 193-194; nota
 * 0133): a Possessão Demoníaca e os contágios de exemplo. O mestre aplica
 * pelo painel nos personagens marcados e o Host rola; o contágio fica como
 * estado no personagem, com as salvaguardas no descanso longo e ao amanhecer.
 */

const SaveSchema = z.strictObject({ ability: AbilitySchema, dc: z.int().min(1).max(40) });

export const AfflictionSchema = z.strictObject({
  id: IdSchema,
  name: TextSchema,
  kind: z.enum(['curse', 'contagion']),
  /** A salvaguarda de quem é exposto (a ferida, a água, a possessão). */
  infection: SaveSchema,
  /** As espécies que não pegam (Cackle Fever: os gnomos). */
  immuneSpecies: z.array(IdSchema).default([]),
  /** Os dias até os efeitos começarem (Cackle Fever e Sewer Plague: 1d4), contados no amanhecer. */
  incubation: DiceSchema.optional(),
  /** O que começa com os efeitos: as condições até o fim do contágio e um nível de Exaustão (`locked`: preso até o fim). */
  symptoms: z.strictObject({
    conditions: z.array(ConditionSchema.exclude(['exhaustion'])).default([]),
    exhaustion: z.enum(['gain', 'locked']).optional(),
  }),
  /** Enquanto tem Exaustão (Sewer Plague): metade da cura dos Dados de Vida; o descanso longo não devolve PV nem tira Exaustão. */
  whileExhausted: z.strictObject({ halfHitDice: z.literal(true).optional(), noLongRestRecovery: z.literal(true).optional() }).optional(),
  /**
   * O riso (Cackle Fever): com Exaustão, ao sofrer dano que não seja do tipo
   * `except`, a salvaguarda; na falha, o dano e a condição, com nova
   * salvaguarda no fim de cada turno e sucesso automático depois de `rounds`.
   */
  laughter: z.strictObject({ ...SaveSchema.shape, damage: DamageSchema, condition: ConditionSchema.exclude(['exhaustion']), except: DamageTypeSchema, rounds: z.int().min(1).max(100) }).optional(),
  /** A possessão: o demônio assume num 1 natural de teste d20; a salvaguarda no fim de cada turno devolve o controle. */
  possession: SaveSchema.optional(),
  /**
   * Combater: a salvaguarda no fim do descanso longo ou ao amanhecer.
   * `successes`: quantos sucessos acabam (Cackle Fever: 3; a possessão: 1);
   * `exhaustionSteps`: a falha dá Exaustão, o sucesso tira, e acaba no 0
   * (Sewer Plague); `immuneAfter`: imune depois de acabar.
   */
  fight: z
    .strictObject({ at: z.enum(['long_rest', 'dawn']), ...SaveSchema.shape, successes: z.int().min(1).max(10).optional(), exhaustionSteps: z.literal(true).optional(), immuneAfter: z.literal(true).optional() })
    .refine((f) => (f.successes === undefined) !== (f.exhaustionSteps === undefined), { message: 'sucessos ou passos de Exaustão' })
    .optional(),
  /** A recuperação (os contágios): `days` de repouso e a salvaguarda; no sucesso, Vantagem para combater até o próximo amanhecer. */
  recuperation: z.strictObject({ days: z.int().min(1).max(30), ...SaveSchema.shape }).optional(),
  /** As magias que acabam (pelo botão, ou sozinhas na cura que tira condições). */
  endedBy: z.array(IdSchema).default([]),
  /** A pomada (Sight Rot): cada dose suprime até o próximo amanhecer; `doses` acabam com o contágio. */
  ointment: z.strictObject({ tool: IdSchema, doses: z.int().min(1).max(10) }).optional(),
  /**
   * Como se espalha: no início do turno, a quem está numa emanação de quem
   * tem (automático no combate), ou pelo contato (o mestre aplica). No
   * sucesso, não pega daquele infectado até o próximo amanhecer.
   */
  spread: z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('emanation'), radius: z.int().min(5).max(120), ...SaveSchema.shape }), z.strictObject({ kind: z.literal('contact'), ...SaveSchema.shape })]).optional(),
  description: TextSchema,
});
export type Affliction = z.infer<typeof AfflictionSchema>;

/** O contágio ou a maldição num personagem (nota 0133). */
export const AfflictionStateSchema = z.strictObject({
  id: IdSchema,
  /** Dias até os efeitos começarem; sem o campo, já começaram. */
  incubating: z.int().min(1).max(30).optional(),
  /** Os sucessos acumulados para combater (Cackle Fever). */
  successes: z.int().min(1).max(10).optional(),
  /** Vantagem para combater até o próximo amanhecer (a recuperação). */
  advantage: z.literal(true).optional(),
  /** Suprimido pela pomada até o próximo amanhecer, e as doses aplicadas. */
  suppressed: z.literal(true).optional(),
  doses: z.int().min(1).max(10).optional(),
  /** Rindo (Cackle Fever), desde a rodada `round` do combate. */
  laughing: z.strictObject({ round: z.int().min(1).optional() }).optional(),
  /** O demônio no controle. */
  controlled: z.literal(true).optional(),
});
export type AfflictionState = z.infer<typeof AfflictionStateSchema>;
