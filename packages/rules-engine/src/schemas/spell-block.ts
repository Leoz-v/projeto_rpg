import { z } from 'zod';
import { AreaSchema } from './area';
import { AbilitySchema, AbilityScoresSchema, ConditionSchema, CreatureTypeSchema, DamageTypeSchema, FeetSchema, IdSchema, SizeSchema, SpeedSchema, TextSchema } from './common';
import { EffectSchema } from './effect';

/**
 * O bloco que fica dentro da magia (nota 0126): Otherworldly Steed, Giant
 * Insect, Draconic Spirit e Animated Object. Os números crescem com o círculo
 * da magia; o ataque e a CD são os de quem conjura; as variantes (o tipo do
 * corcel, o inseto, o tamanho do objeto) mudam partes do bloco. O motor monta
 * o bloco concreto (`spellBlockCreature`) na hora de invocar.
 */

/** Deslocamentos a mais ou trocados (sem o padrão de 30 ft do bloco). */
const SpeedPartSchema = z.strictObject({
  walk: FeetSchema.optional(),
  fly: FeetSchema.optional(),
  swim: FeetSchema.optional(),
  climb: FeetSchema.optional(),
  burrow: FeetSchema.optional(),
  hover: z.boolean().optional(),
});

/** Um número que cresce com o círculo: `base` mais `perLevel` por círculo acima de `fromLevel`. */
export const ScaledSchema = z.strictObject({
  base: z.int(),
  perLevel: z.int().min(0).max(20).default(0),
  fromLevel: z.int().min(0).max(9).default(0),
});
export type Scaled = z.infer<typeof ScaledSchema>;

/**
 * Dano do bloco: `count` dados de `die` lados mais `bonus`; `ability` soma o
 * modificador do atributo de conjuração; sem `type`, o da variante (o corcel,
 * o sopro do dragão).
 */
export const SpellBlockDamageSchema = z.strictObject({
  count: ScaledSchema,
  die: z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(10), z.literal(12)]),
  bonus: ScaledSchema.default({ base: 0, perLevel: 0, fromLevel: 0 }),
  ability: z.literal(true).optional(),
  type: DamageTypeSchema.optional(),
});
export type SpellBlockDamage = z.infer<typeof SpellBlockDamageSchema>;

const blockActionBase = {
  id: IdSchema,
  name: TextSchema,
  activation: z.enum(['action', 'bonus_action', 'reaction']).default('action'),
  /** Um uso por Descanso Longo (os do corcel). */
  perLongRest: z.literal(true).optional(),
  description: TextSchema,
  /** Só nestas variantes (Web Bolt: a aranha). */
  onlyIn: z.array(IdSchema).min(1).optional(),
};

/** Condições impostas, como nas ações dos monstros (`end` pelos turnos da criatura ou do alvo). */
const BlockImposedSchema = z.strictObject({
  conditions: z.array(ConditionSchema.exclude(['exhaustion'])).min(1),
  end: z.enum(['actor_turn_start', 'actor_turn_end', 'target_turn_start', 'target_turn_end']).optional(),
});

export const SpellBlockActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...blockActionBase,
    kind: z.literal('attack'),
    attackKind: z.enum(['melee', 'ranged']),
    reach: FeetSchema.positive().optional(),
    range: FeetSchema.positive().optional(),
    damage: z.array(SpellBlockDamageSchema).min(1),
  }),
  z.strictObject({
    ...blockActionBase,
    kind: z.literal('save'),
    ability: AbilitySchema,
    damage: z.array(SpellBlockDamageSchema).default([]),
    onSuccess: z.enum(['half', 'none']).default('none'),
    imposes: z.array(BlockImposedSchema).default([]),
    area: AreaSchema.optional(),
  }),
  z.strictObject({
    ...blockActionBase,
    kind: z.literal('text'),
    /** Multiattack: `half_level` é metade do círculo (arredondada para baixo). */
    multiattack: z.array(z.strictObject({ count: z.union([z.int().min(1).max(6), z.literal('half_level')]), actions: z.array(IdSchema).min(1) })).min(1).optional(),
  }),
]);
export type SpellBlockAction = z.infer<typeof SpellBlockActionSchema>;

/**
 * Uma variante: o nome, e o que ela troca no bloco (o tipo, o tamanho, os PV,
 * os deslocamentos somados, o tipo de dano). `weight`: quanto conta no limite
 * da magia (Animate Objects: Grande conta 2, Enorme 3).
 */
export const SpellBlockVariantSchema = z.strictObject({
  id: IdSchema,
  name: TextSchema,
  type: CreatureTypeSchema.optional(),
  size: SizeSchema.optional(),
  hp: ScaledSchema.optional(),
  speed: SpeedPartSchema.optional(),
  damageType: DamageTypeSchema.optional(),
  /** Os danos da variante, no lugar dos da ação (o Slam de cada tamanho de objeto). */
  damage: z.record(IdSchema, z.array(SpellBlockDamageSchema).min(1)).optional(),
  weight: z.int().min(1).max(3).default(1),
});
export type SpellBlockVariant = z.infer<typeof SpellBlockVariantSchema>;

export const SpellBlockSchema = z.strictObject({
  name: TextSchema,
  size: SizeSchema,
  type: CreatureTypeSchema,
  alignment: z.string().optional(),
  ac: ScaledSchema,
  hp: ScaledSchema,
  speed: SpeedSchema,
  /** Deslocamentos a mais a partir de um círculo (o voo do corcel no 4º). */
  levelSpeed: z.strictObject({ level: z.int().min(1).max(9), speed: SpeedPartSchema }).optional(),
  abilities: AbilityScoresSchema,
  passivePerception: z.int().min(0),
  languages: z.string().optional(),
  /** Resistências, imunidades e sentidos. */
  effects: z.array(EffectSchema).default([]),
  traits: z.array(z.strictObject({ id: IdSchema, name: TextSchema, description: TextSchema })).default([]),
  actions: z.array(SpellBlockActionSchema).min(1),
  variants: z.array(SpellBlockVariantSchema).default([]),
  /** Quantas criaturas: um número, ou o modificador do atributo de conjuração somando os `weight` (Animate Objects). */
  count: z.union([z.int().min(1).max(10), z.literal('ability_modifier')]).default(1),
  /** Quem conjura escolhe uma das Resistências do bloco e a ganha enquanto a magia durar (Shared Resistances). */
  sharedResistance: z.literal(true).optional(),
  /** Life Bond: quando quem conjura recupera PV de uma magia de 1º círculo ou mais, a criatura a até 5 ft recupera o mesmo. */
  lifeBond: z.literal(true).optional(),
});
export type SpellBlock = z.infer<typeof SpellBlockSchema>;
