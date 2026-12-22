import { z } from 'zod';
import { MapLayerSchema, WallCoordSchema } from '../collision/types';
import { ConditionSpellSchema, InstanceIdSchema, NameSchema, UuidSchema } from '../protocol/common';

/**
 * Schemas e tipos de iluminação dinâmica, ambiente/horário e overrides de tochas do mapa.
 * Módulo puro sem dependências de Node, Electron, React ou PixiJS (nota 0081).
 */

export const MapEnvironmentSchema = z.enum(['exterior', 'interior']);
export type MapEnvironment = z.infer<typeof MapEnvironmentSchema>;

export const TimeOfDaySchema = z.enum(['day', 'dawn', 'dusk', 'twilight', 'night']);
export type TimeOfDay = z.infer<typeof TimeOfDaySchema>;

export const AmbientLightSchema = z.enum(['bright', 'dim', 'darkness']);
export type AmbientLight = z.infer<typeof AmbientLightSchema>;

export const MapLightingConfigSchema = z.strictObject({
  environment: MapEnvironmentSchema,
  timeOfDay: TimeOfDaySchema,
  ambientOverride: AmbientLightSchema.nullable().default(null),
});
export type MapLightingConfig = z.infer<typeof MapLightingConfigSchema>;

export function defaultMapLighting(environment: MapEnvironment = 'exterior', timeOfDay: TimeOfDay = 'day'): MapLightingConfig {
  return { environment, timeOfDay, ambientOverride: null };
}

export const LightAttachmentSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('point'), x: WallCoordSchema, y: WallCoordSchema }),
  z.strictObject({ kind: z.literal('token'), tokenId: UuidSchema }),
]);
export type LightAttachment = z.infer<typeof LightAttachmentSchema>;

/** Ajuste fino da posição do emissor: X/Y em células, altura em pés.
 * Não altera a posição do token ou do modelo que contém a luz. */
export const LightOffsetSchema = z.strictObject({
  x: z.number().min(-10).max(10),
  y: z.number().min(-10).max(10),
  elevationFeet: z.number().min(-50).max(50),
});
export type LightOffset = z.infer<typeof LightOffsetSchema>;
export const ZERO_LIGHT_OFFSET: LightOffset = { x: 0, y: 0, elevationFeet: 0 };

/** A light carried to the edge remains inside the map. */
export function offsetLightCenter(x: number, y: number, offset: LightOffset | undefined, width: number, height: number) {
  return { x: Math.max(0, Math.min(width, x + (offset?.x ?? 0))),
    y: Math.max(0, Math.min(height, y + (offset?.y ?? 0))) };
}

export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const LightRadiusFeetSchema = z.int().min(0).max(300);

/** Opacidade de cor 2D no centro da fonte, em pontos percentuais. */
export const DEFAULT_LIGHT_TINT_PERCENT = 3.1;
export const MAX_LIGHT_TINT_PERCENT = 100;
export const LightTintPercentSchema = z.number().min(0).max(MAX_LIGHT_TINT_PERCENT);

export const MapLightSourceSchema = z.strictObject({
  id: UuidSchema,
  name: NameSchema,
  kind: z.enum(['light', 'darkness']),
  enabled: z.boolean().default(true),
  brightFeet: LightRadiusFeetSchema,
  dimFeet: LightRadiusFeetSchema,
  darknessFeet: LightRadiusFeetSchema.default(0),
  spellLevel: z.int().min(0).max(9).nullable().default(null),
  angleDeg: z.number().min(5).max(360).default(360),
  directionDeg: z.number().min(-360).max(360).default(0),
  color: HexColorSchema.default('#ff9442'),
  tintStrength2d: LightTintPercentSchema.optional(),
  flicker: z.boolean().default(false),
  layer: MapLayerSchema.default('surface'),
  elevationFeet: z.number().min(-20).max(100).default(5),
  attach: LightAttachmentSchema,
  offset: LightOffsetSchema.optional(),
  ownerId: UuidSchema.nullable().default(null),
  spell: ConditionSpellSchema.optional(),
  itemInstanceId: InstanceIdSchema.optional(),
});
export type MapLightSource = z.infer<typeof MapLightSourceSchema>;

export const NewMapLightSourceSchema = z.strictObject({
  name: NameSchema,
  kind: z.enum(['light', 'darkness']),
  enabled: z.boolean().optional(),
  brightFeet: LightRadiusFeetSchema.optional(),
  dimFeet: LightRadiusFeetSchema.optional(),
  darknessFeet: LightRadiusFeetSchema.optional(),
  spellLevel: z.int().min(0).max(9).nullable().optional(),
  angleDeg: z.number().min(5).max(360).optional(),
  directionDeg: z.number().min(-360).max(360).optional(),
  color: HexColorSchema.optional(),
  tintStrength2d: LightTintPercentSchema.optional(),
  flicker: z.boolean().optional(),
  layer: MapLayerSchema.optional(),
  elevationFeet: z.number().min(-20).max(100).optional(),
  attach: LightAttachmentSchema,
  spell: ConditionSpellSchema.optional(),
  itemInstanceId: InstanceIdSchema.optional(),
});
export type NewMapLightSource = z.infer<typeof NewMapLightSourceSchema>;

export const PropLightOverrideSchema = z.enum(['off', 'removed']);
export type PropLightOverride = z.infer<typeof PropLightOverrideSchema>;

export const PropLightIdSchema = z.string().min(1).max(120);
export const PropLightOverridesSchema = z.record(PropLightIdSchema, PropLightOverrideSchema);
export type PropLightOverrides = z.infer<typeof PropLightOverridesSchema>;

/** Ajustes de sessão sobre uma fonte embutida, independentes do estado ligada/desligada. */
export const PropLightSettingsSchema = z.strictObject({
  offset: LightOffsetSchema.optional(),
  color: HexColorSchema.optional(),
  brightFeet: LightRadiusFeetSchema.optional(),
  dimFeet: LightRadiusFeetSchema.optional(),
  tintStrength2d: LightTintPercentSchema.optional(),
  flicker: z.boolean().optional(),
});
export type PropLightSettings = z.infer<typeof PropLightSettingsSchema>;
export const MapPropLightSettingsSchema = z.record(PropLightIdSchema, PropLightSettingsSchema);
export type MapPropLightSettings = z.infer<typeof MapPropLightSettingsSchema>;
