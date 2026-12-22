import { HEX_COLOR_PATTERN, IdSchema } from 'rules-engine/schemas';
import { z } from 'zod';
import { NameSchema, Sha256Schema, UuidSchema } from './protocol/common';

/**
 * An attack or spell effect as data (note 0289): how it moves, what it is made
 * of and what it sounds like. Only appearance, always drawn by the app's own
 * code: no script, file or address comes from here.
 */
export const EFFECT_MATTERS = ['steel', 'fire', 'frost', 'storm', 'sonic', 'ooze', 'holy', 'shadow', 'arcane'] as const;
export const EFFECT_MOTIONS = ['projectile', 'missiles', 'arrow_shot', 'blade', 'thrust', 'blow', 'impact_only'] as const;
export type EffectMatter = (typeof EFFECT_MATTERS)[number];

const Color = z.string().regex(HEX_COLOR_PATTERN);
/** 1 is what the app does on its own; 0 takes it away. */
const Amount = z.number().min(0).max(2);
const Scale = z.number().min(0.5).max(2);

export const EffectSoundSchema = z.strictObject({
  /** `mix:` one of the app's finished sounds; `file:` a single recording from its library; `asset:` an audio file imported into the campaign. */
  source: z.string().regex(/^(?:(?:mix|file):[a-z0-9:._-]{1,60}|asset:[0-9a-f]{64})$/),
  volume: Amount,
  pitch: Scale,
  bass: Amount,
  echo: Amount,
});
export type EffectSound = z.infer<typeof EffectSoundSchema>;

export const MapEffectSchema = z.strictObject({
  motion: z.enum(EFFECT_MOTIONS),
  matter: z.enum(EFFECT_MATTERS),
  colors: z.strictObject({ main: Color, core: Color, spark: Color, smoke: Color.nullable() }),
  size: Scale,
  speed: Scale,
  glow: Amount,
  particles: Amount,
  smoke: Amount,
  trail: Amount,
  /** The flash, the wave and the reach of the impact. */
  weight: Amount,
  sounds: z.strictObject({ leave: EffectSoundSchema.nullable(), land: EffectSoundSchema.nullable() }),
});
export type MapEffect = z.infer<typeof MapEffectSchema>;

/** Where the studio shows an effect: on a token, or over an area. */
export const EFFECT_SCENES = ['token', 'sphere', 'cone', 'line', 'cylinder', 'cube'] as const;
export type EffectScene = (typeof EFFECT_SCENES)[number];

export const MAX_MAP_EFFECTS = 200;
export const MAX_EFFECT_USES = 1000;
export const MAX_EFFECT_SOUNDS = 100;
/** An imported sound: a short one, that every player downloads. */
export const MAX_SOUND_BYTES = 8 * 1024 * 1024;
export const MAX_SOUND_SECONDS = 20;

export const MapEffectDataSchema = z.strictObject({ name: NameSchema, scene: z.enum(EFFECT_SCENES), effect: MapEffectSchema });
export const EffectUseSchema = z.strictObject({ kind: z.enum(['spell', 'weapon']), contentId: IdSchema, effectId: UuidSchema });
export type EffectUse = z.infer<typeof EffectUseSchema>;

/** The effects of a campaign (note 0290): the GM's designs, what uses them and the imported sounds. */
export const MapEffectsSchema = z.strictObject({
  effects: z.record(UuidSchema, MapEffectDataSchema.extend({ id: UuidSchema, revision: z.int().positive() })),
  uses: z.array(EffectUseSchema).max(MAX_EFFECT_USES),
  sounds: z.record(Sha256Schema, z.strictObject({ name: NameSchema })),
});
export type MapEffects = z.infer<typeof MapEffectsSchema>;
export type MapEffectRecord = MapEffects['effects'][string];
