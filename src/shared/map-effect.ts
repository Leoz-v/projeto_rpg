import { HEX_COLOR_PATTERN } from 'rules-engine/schemas';
import { z } from 'zod';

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
  /** `mix:` one of the app's finished sounds; `file:` a single recording from its library. */
  source: z.string().regex(/^(mix|file):[a-z0-9:._-]{1,60}$/),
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
