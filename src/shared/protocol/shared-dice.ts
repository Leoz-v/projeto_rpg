import { z } from 'zod';
import { UuidSchema } from './common';
import sharedFinishes from './shared-dice-finishes.json';

export const SHARED_DIE_FINISHES = sharedFinishes;
export const SharedDieFinishSchema = z.enum(Object.keys(SHARED_DIE_FINISHES) as (keyof typeof SHARED_DIE_FINISHES)[]);
export type SharedDieFinish = z.infer<typeof SharedDieFinishSchema>;

export const DICE_ROLL_ROLES = {
  free: 'Rolagem livre', attack: 'Ataque', check: 'Teste', save: 'Salvaguarda',
  initiative: 'Iniciativa', damage: 'Dano', healing: 'Cura',
} as const;
export const DiceRollRoleSchema = z.enum(Object.keys(DICE_ROLL_ROLES) as (keyof typeof DICE_ROLL_ROLES)[]);
export const DiceRollFinishesSchema = z.partialRecord(DiceRollRoleSchema, SharedDieFinishSchema);
export type DiceRollFinishes = z.infer<typeof DiceRollFinishesSchema>;

// These identifiers refer only to built-in visuals, never to imported files.
export const DICE_STYLE_ROLES = {
  ...DICE_ROLL_ROLES,
  acid: 'Ácido', cold: 'Frio', fire: 'Fogo', force: 'Energia', lightning: 'Elétrico',
  necrotic: 'Necrótico', poison: 'Veneno', psychic: 'Psíquico', radiant: 'Radiante', thunder: 'Trovão',
  bludgeoning: 'Contundente', piercing: 'Perfurante', slashing: 'Cortante',
} as const;
export const DiceStyleRoleSchema = z.enum(Object.keys(DICE_STYLE_ROLES) as (keyof typeof DICE_STYLE_ROLES)[]);
export const DiceStyleScopeSchema = z.enum(['global', 'd4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100']);
const DiceStyleColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/u).transform(value => value.toLowerCase());
export const DiceStyleSchema = z.strictObject({
  diceColor: DiceStyleColorSchema.optional(),
  labelColor: DiceStyleColorSchema.optional(),
  outlineColor: DiceStyleColorSchema.or(z.literal('')).optional(),
  edgeColor: DiceStyleColorSchema.or(z.literal('')).optional(),
  material: z.enum(['plastic', 'metal', 'wood', 'glass', 'stone']).optional(),
  texture: z.enum(['none', 'marble', 'paper', 'cloudy']).optional(),
}).refine(style => style.diceColor !== undefined || style.labelColor !== undefined || style.outlineColor !== undefined
    || style.edgeColor !== undefined || style.material !== undefined || style.texture !== undefined, 'Empty dice style');
export const DiceRoleStylesSchema = z.partialRecord(DiceStyleRoleSchema, z.partialRecord(DiceStyleScopeSchema, DiceStyleSchema));
export type DiceRoleStyles = z.infer<typeof DiceRoleStylesSchema>;
export type DiceStyle = z.infer<typeof DiceStyleSchema>;
export const ActorDiceStylesSchema = z.partialRecord(DiceStyleScopeSchema, DiceStyleSchema);
export type ActorDiceStyles = z.infer<typeof ActorDiceStylesSchema>;

export const MAX_WORLD_DICE_DESIGNS = 24;
export const WORLD_DICE_SIDES = [3, 4, 6, 8, 10, 12, 20, 100] as const;
export const WorldDiceAliasSchema = z.string().regex(/^[a-z][a-z0-9_]{0,23}$/u);
export const WorldDieDesignSchema = z.strictObject({
  alias: WorldDiceAliasSchema,
  name: z.string().trim().min(1).max(40),
  sides: z.literal(WORLD_DICE_SIDES),
  style: DiceStyleSchema,
});
export const WorldDiceDesignsSchema = z.array(WorldDieDesignSchema).max(MAX_WORLD_DICE_DESIGNS)
  .refine(designs => new Set(designs.map(design => design.alias)).size === designs.length);
export type WorldDieDesign = z.infer<typeof WorldDieDesignSchema>;

export const SHARED_DIE_EFFECTS = {
  none: 'Nenhum efeito',
  max_confetti: 'Confete no valor máximo',
  max_sparkles: 'Faíscas no valor máximo',
  min_sparkles: 'Faíscas no valor mínimo',
  always_sparkles: 'Faíscas em qualquer resultado',
} as const;
export const SharedDieEffectSchema = z.enum(Object.keys(SHARED_DIE_EFFECTS) as (keyof typeof SHARED_DIE_EFFECTS)[]);
export type SharedDieEffect = z.infer<typeof SharedDieEffectSchema>;
export const DiceRollEffectsSchema = z.partialRecord(DiceRollRoleSchema, SharedDieEffectSchema);
export type DiceRollEffects = z.infer<typeof DiceRollEffectsSchema>;
export const SharedDieLiveEffectSchema = z.enum(['confetti', 'sparkles']);

export const SHARED_DIE_SIDES = [4, 6, 8, 10, 12, 20, 100] as const;
export const InteractiveDicePolicySchema = z.enum(['disabled', 'opt_in', 'opt_out']);
export type InteractiveDicePolicy = z.infer<typeof InteractiveDicePolicySchema>;
export const InteractiveDicePreferenceSchema = z.enum(['table', 'never', 'requested', 'always']);
export type InteractiveDicePreference = z.infer<typeof InteractiveDicePreferenceSchema>;

export const SharedDiceAccessSchema = z.enum(['everyone', 'gm']);
export type SharedDiceAccess = z.infer<typeof SharedDiceAccessSchema>;

export const MAX_SHARED_DICE = 32;
export const MAX_SHARED_DICE_PER_PLAYER = 8;
export const MAX_SHARED_THROW_DICE = 8;
export const MAX_PENDING_TRAY_ROLLS = 8;
export const TRAY_ROLL_TTL_MS = 60_000;
export const SharedDieSidesSchema = z.literal(SHARED_DIE_SIDES);

/** Match each unused slot to a distinct parked die; d3 stays on the roll card. */
export function missingParkedTrayDice(slots: readonly { sides: number; thrown: boolean }[], available: readonly { sides: number }[]) {
  const counts = new Map<number, number>();
  for (const die of available) counts.set(die.sides, (counts.get(die.sides) ?? 0) + 1);
  const missing: (typeof SHARED_DIE_SIDES)[number][] = [];
  for (const slot of slots) {
    if (slot.thrown) continue;
    const sides = SHARED_DIE_SIDES.find(size => size === slot.sides);
    if (sides === undefined) continue;
    const count = counts.get(sides) ?? 0;
    if (count === 0) missing.push(sides);
    else counts.set(sides, count - 1);
  }
  return missing;
}
export const SharedDiePointSchema = z.strictObject({ x: z.number().min(0.05).max(0.95), y: z.number().min(0.05).max(0.95) });
// Cosmetic launch only. No face, seed, or raw physics state is client-controlled.
export const SharedDieFlickSchema = z.strictObject({
  position: SharedDiePointSchema,
  direction: z.strictObject({ x: z.number().min(-1).max(1), y: z.number().min(-1).max(1) })
    .refine(({ x, y }) => Math.hypot(x, y) >= 0.15 && Math.hypot(x, y) <= 1.001),
});
export const SharedDiePlaybackSchema = z.strictObject({
  id: UuidSchema,
  flick: SharedDieFlickSchema.optional(),
  finish: SharedDieFinishSchema.optional(),
  effect: SharedDieLiveEffectSchema.optional(),
});
export type SharedDieFlick = z.infer<typeof SharedDieFlickSchema>;
export type SharedDiePlayback = z.infer<typeof SharedDiePlaybackSchema>;

export const SharedDieIdentitySchema = z.strictObject({ id: UuidSchema, expectedRevision: z.int().positive() });
const distinctIds = (entries: readonly { id: string }[]) => new Set(entries.map(({ id }) => id)).size === entries.length;
export const SharedDiceGroupDataSchema = z.strictObject({
  dice: z.array(SharedDieIdentitySchema).min(2).max(MAX_SHARED_THROW_DICE).refine(distinctIds),
  launch: z.strictObject({ anchorId: UuidSchema, flick: SharedDieFlickSchema }).optional(),
});
export const SharedDiceGroupPlaybackSchema = z.array(SharedDiePlaybackSchema).min(2).max(MAX_SHARED_THROW_DICE).refine(distinctIds);
export const SharedDieSchema = z.strictObject({
  id: UuidSchema,
  ownerId: UuidSchema,
  sides: SharedDieSidesSchema,
  finish: SharedDieFinishSchema.optional(),
  effect: SharedDieEffectSchema.optional(),
  position: SharedDiePointSchema,
  face: z.int().positive().nullable(),
  revision: z.int().positive(),
}).refine((die) => die.face === null || die.face <= die.sides);

export const SharedDiceSchema = z.array(SharedDieSchema).max(MAX_SHARED_DICE)
  .refine((dice) => new Set(dice.map((die) => die.id)).size === dice.length);
export type SharedDie = z.infer<typeof SharedDieSchema>;
