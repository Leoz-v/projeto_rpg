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

/** What a layer draws (note 0291). */
export const LAYER_KINDS = ['glow', 'ring', 'smoke', 'particles', 'rays', 'lightning', 'sigil'] as const;
export const MAX_EFFECT_LAYERS = 12;
/** All the layers of an effect together: several effects can play at once. */
export const MAX_LAYER_PIECES = 240;

export const EffectLayerSchema = z.strictObject({
  kind: z.enum(LAYER_KINDS),
  name: z.string().max(40),
  /** On who acts, on what flies to the target, or on the target or area. */
  place: z.enum(['source', 'path', 'target']),
  /** The delay counts from when the effect leaves or from when it lands. */
  moment: z.enum(['leave', 'land']),
  /** Milliseconds, before the speed of the effect. */
  delay: z.int().min(0).max(3000),
  duration: z.int().min(100).max(4000),
  /** Only for particles. */
  matter: z.enum(EFFECT_MATTERS),
  color: Color,
  /** `light` adds to the map; `solid` covers it, and reads on a bright one. */
  blend: z.enum(['light', 'solid']),
  opacity: z.number().min(0).max(1),
  fade: z.enum(['quick', 'smooth', 'hold']),
  /** Size at the start and at the end: 1 is the edge of the token or area. Shrinking pulls inwards. */
  from: z.number().min(0).max(4),
  to: z.number().min(0).max(4),
  /** The size of each piece, or the thickness of a line. */
  grain: z.number().min(0.2).max(3),
  count: z.int().min(1).max(40),
  /** Turns per second. */
  spin: z.number().min(-2).max(2),
  rise: z.number().min(0).max(3),
  sound: EffectSoundSchema.nullable(),
});
export type EffectLayer = z.infer<typeof EffectLayerSchema>;
export const layerPieces = (layers: readonly Pick<EffectLayer, 'count'>[]): number => layers.reduce((sum, { count }) => sum + count, 0);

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
  /** Layers of the GM's own over the effect above, which `main` shows or hides. Absent in a simple effect. */
  advanced: z.strictObject({
    main: z.boolean(),
    layers: z.array(EffectLayerSchema).max(MAX_EFFECT_LAYERS).refine((layers) => layerPieces(layers) <= MAX_LAYER_PIECES, { message: 'camadas com peças demais' }),
  }).optional(),
});
export type MapEffect = z.infer<typeof MapEffectSchema>;

/** Where the studio shows an effect: on a token, or over an area. */
export const EFFECT_SCENES = ['token', 'sphere', 'cone', 'line', 'cylinder', 'cube'] as const;
export type EffectScene = (typeof EFFECT_SCENES)[number];

export const MAX_MAP_EFFECTS = 200;
export const MAX_EFFECT_USES = 1000;
export const MAX_EFFECT_SOUNDS = 100;
/** All the effects of a campaign together, as text: every change travels whole. */
export const MAX_EFFECTS_SIZE = 1_000_000;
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
