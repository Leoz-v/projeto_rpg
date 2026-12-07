import { z } from 'zod';
import { AbilitySchema, ConditionSchema, DamageSchema, DamageTypeSchema, DiceSchema, FeetSchema, IdSchema, RepeatStageSchema, RestSchema, SizeSchema, SpeedSchema, TextSchema } from './common';
import { AreaSchema } from './area';
import { EffectSchema, OnDamageEffectSchema } from './effect';
import { SummonSchema } from './summon';

/**
 * Ações declarativas de criaturas (ataque `+5`, dano `2d6+3` cortante, teste
 * de CON CD 13, condição envenenado). O motor propõe o resultado e o mestre
 * confirma ou faz override (Fase 4).
 */

export const ActivationSchema = z.enum(['action', 'bonus_action', 'reaction', 'legendary']);
export type Activation = z.infer<typeof ActivationSchema>;

/**
 * Limite de uso: recarga (`Recharge 5–6`) ou usos por descanso/dia. `lairCount`
 * é o número de usos quando a criatura está no covil (`3/Day, or 4/Day in Lair`).
 */
export const ActionLimitSchema = z.union([
  z.strictObject({ recharge: z.int().min(2).max(6) }),
  z.strictObject({
    /** `turn`: volta no início do turno do monstro ("can't take this action again until the start of its next turn"). */
    per: z.union([RestSchema, z.literal('day'), z.literal('turn')]),
    count: z.int().positive(),
    lairCount: z.int().positive().optional(),
  }),
]);

const actionBase = {
  id: IdSchema,
  name: TextSchema,
  activation: ActivationSchema.default('action'),
  limit: ActionLimitSchema.optional(),
  /** Texto original da ação, exibido na UI. */
  description: z.string().optional(),
};

/**
 * Condições que o acerto ou a falha impõe na hora (nota 0065). A primeira é a
 * principal: `while` são as que duram enquanto ela durar (Impedido enquanto
 * Agarrado). `end` é contado nos turnos do monstro (`actor`) ou do alvo.
 */
export const ImposedConditionsSchema = z.strictObject({
  conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1),
  /** Só em alvos deste tamanho ou menores. */
  maxSize: SizeSchema.optional(),
  escapeDc: z.int().min(1).optional(),
  end: z.enum(['actor_turn_start', 'actor_turn_end', 'target_turn_start', 'target_turn_end']).optional(),
  while: z.array(ConditionSchema.exclude(['exhaustion'])).min(1).optional(),
  /** O alvo repete a salvaguarda no fim de cada turno dele (o Host rola; nota 0144). */
  repeatSave: z.literal(true).optional(),
  /** As etapas da repetida (nota 0145): a segunda falha do Basilisk e dos sopros. */
  stage: RepeatStageSchema.optional(),
});
export type ImposedConditions = z.infer<typeof ImposedConditionsSchema>;

/**
 * Engolir (nota 0097): quem o monstro agarra, do tamanho `maxSize` ou menor,
 * até `capacity` de uma vez, sai de Agarrado e fica com `conditions`; o
 * `digest` é o dano no início ou no fim de cada turno do monstro. `note`: o
 * que fica com o mestre (regurgitar, sair do corpo).
 */
export const SwallowSchema = z.strictObject({
  maxSize: SizeSchema,
  capacity: z.int().min(1).max(10),
  conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1),
  digest: z.strictObject({ damage: z.array(DamageSchema).min(1).max(4), at: z.enum(['turn_start', 'turn_end']) }),
  note: z.string().min(1).max(300).optional(),
});
export type Swallow = z.infer<typeof SwallowSchema>;

export const AttackActionSchema = z.strictObject({
  ...actionBase,
  kind: z.literal('attack'),
  /** `melee_or_ranged`: arma de arremesso ou ataque mágico com alcance e distância. */
  attackKind: z.enum(['melee', 'ranged', 'melee_or_ranged']),
  toHit: z.int(),
  /** Alcance corpo a corpo (`reach`) ou distância (`range`/`longRange`) em pés. */
  reach: FeetSchema.positive().optional(),
  range: FeetSchema.positive().optional(),
  longRange: FeetSchema.positive().optional(),
  /** Dano do acerto. Vazio quando o acerto só aplica efeitos (ex.: agarrar). */
  damage: z.array(DamageSchema).default([]),
  /** Condições aplicadas ao acertar, sem ressalva (as condicionais ficam na descrição). */
  onHitConditions: z.array(ConditionSchema).default([]),
  imposes: z.array(ImposedConditionsSchema).default([]),
});

export const SaveActionSchema = z.strictObject({
  ...actionBase,
  kind: z.literal('save'),
  ability: AbilitySchema,
  dc: z.int().min(1),
  damage: z.array(DamageSchema).default([]),
  /** Efeito do sucesso na salvaguarda sobre o dano. */
  onSuccess: z.enum(['half', 'none']).default('none'),
  /** Condições aplicadas na falha, sem ressalva (as condicionais ficam na descrição). */
  onFailConditions: z.array(ConditionSchema).default([]),
  imposes: z.array(ImposedConditionsSchema).default([]),
  /** Na falha, o alvo é engolido (Swallow do Behir; nota 0097). */
  swallow: SwallowSchema.optional(),
  /** A área de efeito (o sopro em Cone; nota 0098), para o gabarito no mapa. */
  area: AreaSchema.optional(),
});

/** Magia de um Spellcasting de criatura: à vontade ou N vezes por dia. */
export const CreatureSpellSchema = z.strictObject({
  spellId: IdSchema,
  uses: z.union([z.literal('at_will'), z.strictObject({ per: z.literal('day'), count: z.int().positive() })]),
  /** Nível em que é conjurada (`Fireball (level 4 version)`). */
  level: z.int().min(1).max(9).optional(),
  /** Ressalva publicada (ex.: `cast before combat`). */
  note: z.string().optional(),
});

/** Spellcasting de criatura: conjura magias do compêndio sem espaços de magia. */
export const SpellcastingActionSchema = z.strictObject({
  ...actionBase,
  kind: z.literal('spellcasting'),
  ability: AbilitySchema,
  /** CD de salvaguarda e bônus de ataque publicados (ausentes se nenhuma magia os usa). */
  dc: z.int().min(1).optional(),
  toHit: z.int().optional(),
  spells: z.array(CreatureSpellSchema).min(1),
});

/**
 * Multiattack (nota 0066): opções de passos, cada passo com quantas vezes e
 * quais ações de ataque ou salvaguarda, ou magias do bloco (`spell_<id>`). `replace`: até `max` trocas, cada uma
 * no lugar de `cost` usos (só da ação `from`, se houver).
 */
export const MultiattackSchema = z.strictObject({
  options: z.array(z.strictObject({ steps: z.array(z.strictObject({ count: z.int().min(1).max(6), actions: z.array(IdSchema).min(1) })).min(1) })).min(1),
  replace: z.strictObject({ max: z.int().min(1).max(6), cost: z.int().min(1).max(2), actions: z.array(IdSchema).min(1), from: IdSchema.optional() }).optional(),
});
export type Multiattack = z.infer<typeof MultiattackSchema>;

/**
 * Reação do monstro, usada pelo mestre depois, na entrada do chat (nota 0095):
 * - `hit` / `melee_hit`: o próprio monstro foi atingido (por um ataque corpo
 *   a corpo, no `melee_hit`: Parry); `ally_hit`: outra criatura a até `range`
 *   ft dele foi atingida (Protection); `roll`: ele ou outra criatura a até
 *   `range` ft fez um teste ou uma salvaguarda (Burst of Ingenuity).
 * - `acBonus`: CA a mais contra o ataque, que pode virar erro; com
 *   `untilNextTurn`, também até o início do próximo turno do monstro (Shield).
 * - `rollBonus`: soma no teste ou na salvaguarda.
 * - `then`: uma ação do bloco contra quem atacou, depois; `onlyOnMiss`, só se
 *   o ataque passou a errar (Riposte).
 * - `note`: o que fica com o mestre (o teleporte do Whirlwind of Sand).
 */
export const MonsterReactionSchema = z
  .strictObject({
    trigger: z.enum(['hit', 'melee_hit', 'ally_hit', 'roll']),
    range: FeetSchema.positive().optional(),
    acBonus: z.int().min(1).max(10).optional(),
    untilNextTurn: z.literal(true).optional(),
    rollBonus: z.int().min(1).max(10).optional(),
    then: z.strictObject({ actionId: IdSchema, onlyOnMiss: z.literal(true).optional() }).optional(),
    /** Também conjura Counterspell contra uma magia conjurada (Protective Magic; nota 0138), com a CD do Spellcasting do bloco. */
    counterspell: z.literal(true).optional(),
    note: z.string().min(1).max(200).optional(),
  })
  .refine((r) => (r.trigger === 'roll') === (r.rollBonus !== undefined), { message: 'rollBonus só (e sempre) no gatilho roll' })
  .refine((r) => r.trigger !== 'roll' || (r.acBonus === undefined && r.then === undefined), { message: 'no gatilho roll, só rollBonus' })
  .refine((r) => r.untilNextTurn === undefined || r.acBonus !== undefined, { message: 'untilNextTurn só com acBonus' })
  .refine((r) => (r.trigger === 'ally_hit' || r.trigger === 'roll') === (r.range !== undefined), { message: 'range só (e sempre) em ally_hit e roll' })
  .refine((r) => r.trigger === 'roll' || r.acBonus !== undefined || r.then !== undefined, { message: 'a reação precisa fazer algo' });
export type MonsterReaction = z.infer<typeof MonsterReactionSchema>;

/**
 * Ação que conjura uma magia do compêndio (nota 0096): Frightful Presence
 * (Fear), Divine Aid (uma de várias), Misty Step. Sem `ability`, o atributo,
 * a CD e o bônus vêm do Spellcasting do bloco ("using the same spellcasting
 * ability as Spellcasting"). O uso é o da própria ação (recarga, lendária,
 * por dia).
 */
export const ActionCastsSchema = z
  .strictObject({
    /** `replaces`: a magia que pode tomar o lugar de uma das outras, uma vez por uso (Hold Monster no Hellfire Spellcasting; nota 0138). */
    spells: z.array(z.strictObject({ spellId: IdSchema, level: z.int().min(1).max(9).optional(), replaces: z.literal(true).optional() })).min(1),
    ability: AbilitySchema.optional(),
    dc: z.int().min(1).optional(),
    /** Quantas magias a ação conjura de uma vez (Hellfire Spellcasting: duas; nota 0138). Sem ele, uma. */
    count: z.int().min(2).max(3).optional(),
    note: z.string().min(1).max(200).optional(),
  })
  .refine((c) => c.count !== undefined || c.spells.every((s) => s.replaces === undefined), { message: 'replaces só com count' })
  .refine((c) => c.spells.some((s) => s.replaces === undefined), { message: 'uma das magias é a principal' });
export type ActionCasts = z.infer<typeof ActionCastsSchema>;

/**
 * Efeito direto de uma ação (nota 0097): no próprio monstro (`self`), em outra
 * criatura (`other`) ou em um dos dois, a até `range` ft. `tempHp`: PV
 * temporários rolados; `effects`: efeitos no alvo até o início ou o fim
 * (`until`) do próximo turno do monstro; `conditions`: no alvo; `selfHeal`:
 * cura do monstro; `then`: uma ação do bloco contra o alvo, depois (Rampage).
 */
export const MonsterBoostSchema = z
  .strictObject({
    target: z.enum(['self', 'other', 'self_or_other']),
    range: FeetSchema.positive().optional(),
    tempHp: DiceSchema.optional(),
    effects: z.array(OnDamageEffectSchema).min(1).max(5).optional(),
    until: z.enum(['turn_start', 'turn_end']).optional(),
    conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1).max(5).optional(),
    selfHeal: DiceSchema.optional(),
    then: z.strictObject({ actionId: IdSchema }).optional(),
    note: z.string().min(1).max(300).optional(),
  })
  .refine((b) => (b.effects !== undefined) === (b.until !== undefined), { message: 'effects e until juntos' })
  .refine((b) => b.target !== 'self' || (b.range === undefined && b.then === undefined), { message: 'em si mesmo, sem alcance nem ação seguinte' })
  .refine((b) => b.tempHp !== undefined || b.effects !== undefined || b.conditions !== undefined || b.selfHeal !== undefined || b.then !== undefined, { message: 'o efeito precisa fazer algo' });
export type MonsterBoost = z.infer<typeof MonsterBoostSchema>;

/**
 * Dividir-se (nota 0120; Split do Black Pudding e do Ochre Jelly): a Reação
 * quando a criatura, de um dos tamanhos `sizes` e com `minHp` PV ou mais,
 * fica Sangrando ou sofre dano de um dos `damageTypes`. Vira duas, um tamanho
 * menores, com metade dos PV cada (arredondada para baixo), na iniciativa dela.
 */
export const SplitSchema = z.strictObject({
  sizes: z.array(SizeSchema).min(1),
  minHp: z.int().min(1),
  damageTypes: z.array(DamageTypeSchema).min(1),
});
export type Split = z.infer<typeof SplitSchema>;

/**
 * O Shape-Shift do monstro (nota 0125): as formas do próprio bloco, que mudam
 * o tamanho, os deslocamentos (substituídos) e as defesas (`effects`, a névoa
 * do vampiro), sem trocar o resto das estatísticas. `noActions`: na forma, só
 * a própria troca (a névoa). `onlyIn`: as ações que valem só em algumas formas
 * (pelo id da forma, com o da forma verdadeira). `atZeroHp`: a forma que o
 * monstro toma a 0 PV em vez de morrer (Misty Escape).
 */
export const ShapeShiftSchema = z.strictObject({
  trueForm: z.strictObject({ id: IdSchema, name: TextSchema }),
  forms: z
    .array(
      z.strictObject({
        id: IdSchema,
        name: TextSchema,
        size: SizeSchema.optional(),
        speed: SpeedSchema.optional(),
        effects: z.array(EffectSchema).default([]),
        noActions: z.literal(true).optional(),
      }),
    )
    .min(1),
  onlyIn: z.record(IdSchema, z.array(IdSchema).min(1)).default({}),
  atZeroHp: IdSchema.optional(),
});
export type ShapeShift = z.infer<typeof ShapeShiftSchema>;

/** Ação sem resolução automática: só texto para o mestre (menos o Multiattack, as ações lendárias que encadeiam as outras, as reações estruturadas, as que conjuram magias e as de efeito direto). */
export const TextActionSchema = z.strictObject({
  ...actionBase,
  kind: z.literal('text'),
  description: TextSchema,
  multiattack: MultiattackSchema.optional(),
  reaction: MonsterReactionSchema.optional(),
  casts: ActionCastsSchema.optional(),
  boost: MonsterBoostSchema.optional(),
  swallow: SwallowSchema.optional(),
  /** Cria criaturas no mapa (Animate Trees, Create Specter; nota 0120). */
  summon: SummonSchema.optional(),
  split: SplitSchema.optional(),
  shapeShift: ShapeShiftSchema.optional(),
});

export const ActionSchema = z.discriminatedUnion('kind', [
  AttackActionSchema,
  SaveActionSchema,
  SpellcastingActionSchema,
  TextActionSchema,
]);
export type Action = z.infer<typeof ActionSchema>;
