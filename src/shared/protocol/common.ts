import { AbilitySchema, AfflictionStateSchema, ConditionSchema, DamageTypeSchema, DiceSchema, ExhaustionCauseSchema, IdSchema, OngoingHazardSchema, RepeatStageSchema, SkillSchema } from 'rules-engine/schemas';
import { z } from 'zod';
import { MAX_AFFLICTION_GUARDS, MAX_AFFLICTIONS, MAX_CELL_PX, MAX_HIT_POINTS, MAX_MAP_CELLS, MAX_REPEAT_SAVES } from './constants';

/** Ids de mensagens, jogadores, campanhas e de tudo o que o Host gera. */
export const UuidSchema = z.uuid();

/** SHA-256 de um asset: 64 caracteres hexadecimais minúsculos. */
export const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/, 'SHA-256 inválido');

/** Posição em unidades de mundo (canto superior esquerdo do token). */
export const PointSchema = z.strictObject({ x: z.int().nonnegative(), y: z.int().nonnegative() });
export type Point = z.infer<typeof PointSchema>;

/** Orientação do token em graus (0..359, sentido horário). */
export const TokenRotationSchema = z.int().min(0).max(359);

export const TokenBaseFinishSchema = z.enum([
  'walnut', 'wood', 'leather', 'paper', 'fiber',
  'metal', 'bronze', 'bronze02', 'bronze03', 'bronze03a', 'bronze03b', 'bronze04',
  'stone', 'marble', 'brick', 'tile', 'alienrock',
  'dragon', 'feather', 'lizard', 'skulls', 'tiger', 'leopard', 'cheetah',
  'ice', 'fire', 'water', 'lava', 'hell', 'fuel', 'portal', 'astral', 'stars', 'cloudy', 'cloudyAlt',
  'stainedglass', 'glitter', 'speckles', 'radial', 'watercolor',
]);
export type TokenBaseFinish = z.infer<typeof TokenBaseFinishSchema>;
export const DEFAULT_TOKEN_BASE_FINISH = 'walnut';

/**
 * Aparência da imagem no token (nota 0394). `auto` reconhece a arte pronta pela
 * transparência; `ready` a mostra inteira, sem moldura; `portrait` a recorta na
 * forma escolhida. Zoom em %, deslocamento em % do lado do token.
 */
export const TokenLookSchema = z.strictObject({
  style: z.enum(['auto', 'portrait', 'ready']),
  shape: z.enum(['circle', 'square']),
  frame: z.enum(['classic', 'thin', 'ornate', 'none']),
  baseFinish: TokenBaseFinishSchema.optional(),
  /** Cor do fundo e da moldura, ou `null` para a cor de jogador ou de NPC. */
  color: z.string().regex(/^#[0-9a-f]{6}$/, 'cor inválida').nullable(),
  zoom: z.int().min(50).max(300),
  offsetX: z.int().min(-100).max(100),
  offsetY: z.int().min(-100).max(100),
});
export type TokenLook = z.infer<typeof TokenLookSchema>;

/** Miniatura 3D do token (nota 0397): o modelo e o ajuste sobre o encaixe automático na base. */
export const TokenMiniatureSchema = z.strictObject({
  /** SHA-256 do arquivo GLB. */
  model: Sha256Schema,
  /** Tamanho em %, sobre o encaixe automático. */
  scale: z.int().min(25).max(400),
  /** Giro do modelo em graus, para a frente dele coincidir com a do token. */
  rotation: z.int().min(0).max(359),
  /** Altura sobre a base, em % do lado do token. */
  lift: z.int().min(-100).max(100),
});
export type TokenMiniature = z.infer<typeof TokenMiniatureSchema>;

/** Elevação do token em pés (−1000..1000). */
export const TokenElevationSchema = z.int().min(-1000).max(1000);

/** Id de uma entrada do inventário (gerado pelo Host). */
export const InstanceIdSchema = z.string().min(1).max(64);

/** Dano extra marcado por quem ataca (nota 0077), com o tipo quando há escolha e as opções trocadas por dados (Cunning Strike, nota 0085). */
/** De onde vem o ataque de um personagem (nota 0104): a ação Attack, o ataque extra da propriedade Light ou outro (reação, característica). */
export const AttackUseSchema = z.enum(['attack', 'light', 'other']);
export type AttackUse = z.infer<typeof AttackUseSchema>;

export const ChosenRiderSchema = z.strictObject({ id: IdSchema, damageType: DamageTypeSchema.optional(), options: z.array(IdSchema).min(1).max(5).optional() });

/** PV sofridos e temporários (os PV atuais são o máximo menos o dano; o máximo é derivado). */
export const HitPointStateSchema = z.strictObject({ damage: z.int().nonnegative(), temp: z.int().nonnegative() });
/** max é sempre o máximo efetivo; tempMax é o ajuste manual assinado da instância. */
export const TokenHitPointStateSchema = HitPointStateSchema.extend({
  max: z.int().min(1).max(MAX_HIT_POINTS),
  tempMax: z.int().min(-MAX_HIT_POINTS).max(MAX_HIT_POINTS).optional(),
}).refine(hp => hp.max - (hp.tempMax ?? 0) >= 1 && hp.max - (hp.tempMax ?? 0) <= MAX_HIT_POINTS, 'PV máximos base inválidos');

/** Condição que se põe e tira na mesa (a Exaustão tem nível, à parte). */
export const TableConditionSchema = ConditionSchema.exclude(['exhaustion']);
export type TableCondition = z.infer<typeof TableConditionSchema>;

/** Nível máximo de Exaustão (SRD 5.2.1: no 6, a criatura morre). */
export const MAX_EXHAUSTION_LEVEL = 6;

/** Início ou fim de um turno. */
export const TurnEdgeSchema = z.enum(['turn_start', 'turn_end']);

/** Até o início ou o fim do turno de um combatente numa rodada (durações por turno, nota 0042). */
export const TurnExpirySchema = z.strictObject({ at: TurnEdgeSchema, tokenId: UuidSchema, round: z.int().min(1) });
export type TurnExpiryValue = z.infer<typeof TurnExpirySchema>;

/** Condições ativas de uma criatura na mesa e o nível de Exaustão. */
/** Condição imposta por uma magia (nota 0056): quem conjurou e a magia; com Concentração, cai quando ela acaba. */
export const ConditionSpellSchema = z.union([z.strictObject({ characterId: UuidSchema, spellId: IdSchema, castingId: UuidSchema.optional() }), z.strictObject({ tokenId: UuidSchema, spellId: IdSchema, castingId: UuidSchema.optional() })]);
/** Quem conjurou (personagem, ou monstro pelo token; nota 0067) e a magia. */
export type SpellLink = z.infer<typeof ConditionSpellSchema>;

/** A mesma magia, conjurada por quem. */
export const sameSpellLink = (a: SpellLink | undefined, b: SpellLink): boolean => a?.spellId === b.spellId && a.castingId === b.castingId && sameCaster(a, b);

/** Conjuradas pelo mesmo personagem ou monstro. */
export function sameCaster(a: SpellLink, b: SpellLink): boolean {
  if ('characterId' in a) return 'characterId' in b && a.characterId === b.characterId;
  return 'tokenId' in b && a.tokenId === b.tokenId;
}

/**
 * Uma salvaguarda que a criatura repete (nota 0144): a de uma magia (`spell`,
 * quem conjurou e a magia) ou de uma ação de monstro, com a falha `save` (a
 * entrada `save_roll`) que pôs as condições. No sucesso, o que veio dela
 * acaba na criatura. `at`: no fim ou no início de cada turno dela, ou só
 * pelo botão (`action`); `onDamage`: ao sofrer dano. `damage`: o dano de
 * cada falha. `whileCondition`: só enquanto ela tem a condição.
 */
export const RepeatSaveSchema = z.strictObject({
  id: UuidSchema,
  name: z.string().min(1).max(100),
  ability: AbilitySchema,
  dc: z.int().min(1).max(40),
  at: z.enum(['turn_end', 'turn_start', 'action']).optional(),
  onDamage: z.enum(['normal', 'advantage']).optional(),
  damage: z.array(z.strictObject({ dice: DiceSchema, type: DamageTypeSchema })).min(1).max(4).optional(),
  whileCondition: ConditionSchema.exclude(['exhaustion']).optional(),
  /** Contra magia: as Vantagens contra magias valem. */
  magical: z.literal(true).optional(),
  spell: z.union([z.strictObject({ characterId: UuidSchema, spellId: IdSchema, castingId: UuidSchema.optional() }), z.strictObject({ tokenId: UuidSchema, spellId: IdSchema, castingId: UuidSchema.optional() })]).optional(),
  save: UuidSchema,
  /** As etapas (nota 0145), com os sucessos e as falhas já contados nas repetidas. */
  stage: RepeatStageSchema.extend({ successes: z.int().min(0).max(2), failures: z.int().min(0).max(2) }).optional(),
});
export type RepeatSave = z.infer<typeof RepeatSaveSchema>;

export const ConditionStateSchema = z.strictObject({
  active: z
    .array(z.strictObject({ condition: TableConditionSchema, until: TurnExpirySchema.optional(), spell: ConditionSpellSchema.optional(), /** Sai junto com esta (Impedido enquanto Agarrado; nota 0065). */ with: TableConditionSchema.optional(), /** Acaba se o alvo sofrer dano, menos o do uso `entryId` (Turn Undead; nota 0082). */ endsOnDamage: z.strictObject({ entryId: UuidSchema }).optional(), /** Posta pela falha na salvaguarda `save_roll` desta entrada, para desfazer se ela virar sucesso (nota 0091). */ fromSave: UuidSchema.optional(), /** Quem impôs, por uma ação de monstro (quem agarra; nota 0094). */ by: UuidSchema.optional(), /** Engolido por `by` (nota 0097): o dano da digestão no turno dele. */ swallowed: z.literal(true).optional() }))
    .max(TableConditionSchema.options.length)
    .refine((list) => new Set(list.map((c) => c.condition)).size === list.length, { message: 'condição repetida' }),
  exhaustion: z.int().min(0).max(MAX_EXHAUSTION_LEVEL),
  /** Perigos que duram turnos (nota 0132): em chamas e sufocando. */
  ongoing: z.array(OngoingHazardSchema).max(OngoingHazardSchema.options.length).refine((l) => new Set(l).size === l.length, { message: 'perigo repetido' }).optional(),
  /** Os níveis de Exaustão presos a uma causa que não acabou (nota 0132): o descanso longo não os tira. */
  exhaustionFrom: z.partialRecord(ExhaustionCauseSchema, z.int().min(1).max(MAX_EXHAUSTION_LEVEL)).optional(),
  /** Maldições e contágios (nota 0133), só nos personagens. */
  afflictions: z.array(AfflictionStateSchema).max(MAX_AFFLICTIONS).refine((l) => new Set(l.map((a) => a.id)).size === l.length, { message: 'contágio repetido' }).optional(),
  /** De onde não pega até o próximo amanhecer (`from`: o token do infectado) ou nunca mais (sem `from`: venceu o contágio). */
  afflictionGuard: z.array(z.strictObject({ id: IdSchema, from: UuidSchema.optional() })).max(MAX_AFFLICTION_GUARDS).optional(),
  /** As salvaguardas que a criatura repete (nota 0144). */
  repeats: z.array(RepeatSaveSchema).max(MAX_REPEAT_SAVES).optional(),
});
export type ConditionState = z.infer<typeof ConditionStateSchema>;

/** Sem condições. */
export const NO_CONDITIONS: ConditionState = { active: [], exhaustion: 0 };

/** Salvaguardas contra a Morte de um personagem (nota 0044). */
export const DeathSavesSchema = z.strictObject({
  successes: z.int().min(0).max(3),
  failures: z.int().min(0).max(3),
  stable: z.boolean(),
  dead: z.boolean(),
});
export type DeathSaves = z.infer<typeof DeathSavesSchema>;

/** Pontuação opcional de lealdade, administrada exclusivamente pelo mestre. */
export const MAX_NPC_LOYALTY = 20;
export const NpcLoyaltySchema = z.int().min(0).max(MAX_NPC_LOYALTY);

/** Magia em que o personagem se concentra (nota 0045); o nome vem do compêndio, para o chat e a tela. */
/** `advantage`: Vantagem nas salvaguardas para manter esta Concentração (Extended Spell; nota 0109). */
export const ConcentrationSchema = z.strictObject({ spellId: z.string().min(1).max(64), name: z.string().min(1).max(100), castingId: UuidSchema.optional(), advantage: z.literal(true).optional() });
export type Concentration = z.infer<typeof ConcentrationSchema>;

/** O id da conjuração é o id da entrada spell_cast. Estados antigos não têm esse campo. */
export function concentrationMatchesCast(current: Concentration | null | undefined, spellId: string | undefined, entryId: string): boolean {
  return current != null && current.spellId === spellId && (current.castingId === undefined || current.castingId === entryId);
}

export function concentrationMatchesLink(current: Concentration | null | undefined, link: { spellId: string; castingId?: string | undefined }): boolean {
  return current != null && current.spellId === link.spellId && current.castingId === link.castingId;
}

/** Tamanhos de Dado de Vida das classes. */
export const HitDieSchema = z.union([z.literal(6), z.literal(8), z.literal(10), z.literal(12)]);

/** Dados de Vida gastos por tamanho do dado, como texto ("10": 2) (nota 0050). */
export const NpcHitDieSchema = z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(10), z.literal(12), z.literal(20)]);
export const NpcHitDiceSpentSchema = z.int().min(0).max(200);
export const HitDiceSpentSchema = z.partialRecord(z.enum(['6', '8', '10', '12']), z.int().min(1).max(20));

/** Espaços de magia gastos: por círculo ("1": 2) e os da Magia de Pacto (nota 0051). */
export const SpellSlotsSpentSchema = z.strictObject({
  byLevel: z.partialRecord(z.enum(['1', '2', '3', '4', '5', '6', '7', '8', '9']), z.int().min(1).max(20)),
  pact: z.int().min(0).max(10),
  /** Espaços criados com pontos (Font of Magic; nota 0109), por círculo; somem no descanso longo. */
  created: z.partialRecord(z.enum(['1', '2', '3', '4', '5', '6', '7', '8', '9']), z.int().min(1).max(20)).optional(),
});

/** Usos gastos de cada recurso, pelo id do recurso (nota 0052). */
export const ResourcesSpentSchema = z.record(z.string().regex(/^[a-z0-9_]+$/).max(64), z.int().min(1).max(1000));

/** Um espaço de magia: de um círculo, ou da Magia de Pacto. */
export const SpellSlotRefSchema = z.union([z.strictObject({ level: z.int().min(1).max(9) }), z.literal('pact')]);
export type SpellSlotRef = z.infer<typeof SpellSlotRefSchema>;

/** Alvo de PV e condições: um personagem, ou um token. */
export const CreatureTargetSchema = z.union([z.strictObject({ characterId: UuidSchema }), z.strictObject({ tokenId: UuidSchema })]);
export type CreatureTarget = z.infer<typeof CreatureTargetSchema>;

/** O que se rola a partir da ficha (`roll.d20`). */
export const SheetRollTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('ability'), ability: AbilitySchema }),
  z.strictObject({ kind: z.literal('skill'), skill: SkillSchema }),
  z.strictObject({ kind: z.literal('tool'), toolId: IdSchema, instanceId: z.string().min(1).max(64).optional(), ability: AbilitySchema.optional(), skill: SkillSchema.optional() }),
  z.strictObject({ kind: z.literal('save'), ability: AbilitySchema }),
  z.strictObject({ kind: z.literal('initiative') }),
  z.strictObject({ kind: z.literal('death_save') }),
  z.strictObject({ kind: z.literal('attack'), instanceId: z.string().min(1).max(64) }),
]);
export type SheetRollTarget = z.infer<typeof SheetRollTargetSchema>;

export const MANUAL_SHEET_ROLL_TTL_MS = 60_000;
export const ManualSheetRollTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('attack'), instanceId: z.string().min(1).max(64) }),
  z.strictObject({ kind: z.literal('ability'), ability: AbilitySchema }),
  z.strictObject({ kind: z.literal('skill'), skill: SkillSchema }),
  z.strictObject({ kind: z.literal('save'), ability: AbilitySchema }),
]);

/** Testes avulsos do bloco de um token de monstro. */
export const NpcRollTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('ability'), ability: AbilitySchema }),
  z.strictObject({ kind: z.literal('skill'), skill: SkillSchema }),
  z.strictObject({ kind: z.literal('tool'), toolId: IdSchema, ability: AbilitySchema.optional(), skill: SkillSchema.optional() }),
  z.strictObject({ kind: z.literal('save'), ability: AbilitySchema }),
  z.strictObject({ kind: z.literal('initiative') }),
]);
export type NpcRollTarget = z.infer<typeof NpcRollTargetSchema>;

/** O que uma salvaguarda evita (`roll.against` do motor): uma condição e/ou a origem mágica. */
export const RollAgainstSchema = z
  .strictObject({ condition: ConditionSchema.optional(), source: z.enum(['spell', 'magic']).optional() })
  .refine((a) => a.condition !== undefined || a.source !== undefined, { message: 'informe a condição ou a origem' });

export const NameSchema = z.string().min(1).max(100);
export const LabelSchema = z.string().min(1).max(100);
// The first paragraph identifies a public description snapshot. As with
// ordinary messages, the content never grants authority over a character.
export const ChatTextSchema = z.string().min(1).max(32_000).refine(text =>
  text.length <= 2000 || /^(?:Magia|Item|Característica): [^\r\n]{1,256}\r?\n\r?\n\S/u.test(text));
/** Mapas têm de 1 a 200 células por lado. */
export const MapCellsSchema = z.int().min(1).max(MAX_MAP_CELLS);
/** Pixels da imagem de fundo por célula do grid. */
export const MapCellPxSchema = z.int().min(1).max(MAX_CELL_PX);
/** Deslocamento em pixels (X/Y) da imagem de fundo em relação à origem do grid. */
export const MapGridOffsetPxSchema = z.int().min(-MAX_CELL_PX).max(MAX_CELL_PX);
