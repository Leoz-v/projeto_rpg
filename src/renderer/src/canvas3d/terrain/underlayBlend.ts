import type { ColorVariation } from './materials';

/** Per-layer terrain appearance. No material IDs or gameplay geometry are changed. */
export interface UnderlayBlendSettings {
  readonly windowSize: number;
  readonly strength: number;
  /** Existing procedural tone variation relative to the authored material (default 100%). */
  readonly variationStrength?: number;
  /** Spatial scale of procedural color patches relative to the authored material (default 100%). */
  readonly patchScale?: number;
}

export const DEFAULT_UNDERLAY_BLEND: UnderlayBlendSettings = { windowSize: 10, strength: 100 };
export const MAX_UNDERLAY_BLEND_WINDOW = 21;
export const DEFAULT_VARIATION_PERCENT = 100;
export const MAX_VARIATION_STRENGTH = 200;
export const MIN_PATCH_SCALE = 25;
export const MAX_PATCH_SCALE = 200;

export const UNDERLAY_BLEND_PRESETS = [
  { id: 'hard', label: 'Sem Mescla', description: 'Mantém as cores de cada material.', windowSize: 1, strength: 0 },
  { id: 'subtle', label: 'Sutil', description: 'Bordas discretas, pouco deslocamento de cor.', windowSize: 3, strength: 50 },
  { id: 'natural', label: 'Natural', description: 'Transição curta, preserva manchas menores.', windowSize: 5, strength: 100 },
  { id: 'classic', label: 'Clássico', description: 'Mescla clássica de 10 × 10 células.', windowSize: 10, strength: 100 },
  { id: 'wide', label: 'Difuso', description: 'Transições longas entre regiões de terreno.', windowSize: 17, strength: 100 },
  { id: 'organic', label: 'Orgânico', description: 'Manchas menores e mais contrastadas, com transições de cor moderadas.', windowSize: 7, strength: 75, variationStrength: 180, patchScale: 65 },
] as const;

export function normalizeUnderlayBlend(raw: unknown): UnderlayBlendSettings {
  const input = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const clamp = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
  const variationStrength = clamp(input.variationStrength, DEFAULT_VARIATION_PERCENT, 0, MAX_VARIATION_STRENGTH);
  const patchScale = clamp(input.patchScale, DEFAULT_VARIATION_PERCENT, MIN_PATCH_SCALE, MAX_PATCH_SCALE);
  return {
    ...(variationStrength !== DEFAULT_VARIATION_PERCENT ? { variationStrength } : {}),
    ...(patchScale !== DEFAULT_VARIATION_PERCENT ? { patchScale } : {}),
    windowSize: clamp(input.windowSize, DEFAULT_UNDERLAY_BLEND.windowSize, 1, MAX_UNDERLAY_BLEND_WINDOW),
    strength: clamp(input.strength, DEFAULT_UNDERLAY_BLEND.strength, 0, 100),
  };
}

export function sameUnderlayBlend(a: UnderlayBlendSettings, b: UnderlayBlendSettings): boolean {
  return a.windowSize === b.windowSize && a.strength === b.strength &&
    (a.variationStrength ?? DEFAULT_VARIATION_PERCENT) === (b.variationStrength ?? DEFAULT_VARIATION_PERCENT) &&
    (a.patchScale ?? DEFAULT_VARIATION_PERCENT) === (b.patchScale ?? DEFAULT_VARIATION_PERCENT);
}

/** Even windows preserve the original RS2 bias (+1 on positive axes); odd windows are symmetric. */
export function underlayBlendOffsets(settings: UnderlayBlendSettings): readonly [number, number] {
  const size = settings.strength === 0 ? 1 : settings.windowSize;
  return [-Math.floor((size - 1) / 2), Math.floor(size / 2)];
}


/** Apply user controls to the existing deterministic color-noise field, not to material IDs or surface geometry. */
export function scaleUnderlayVariation(variation: ColorVariation, settings: UnderlayBlendSettings): ColorVariation {
  const strength = (settings.variationStrength ?? DEFAULT_VARIATION_PERCENT) / 100;
  const scale = (settings.patchScale ?? DEFAULT_VARIATION_PERCENT) / 100;
  if (strength === 1 && scale === 1) return variation;
  return {
    ...variation,
    macroHue: variation.macroHue * strength,
    macroSaturation: variation.macroSaturation * strength,
    macroLightness: variation.macroLightness * strength,
    tileHue: variation.tileHue * strength,
    tileSaturation: variation.tileSaturation * strength,
    tileLightness: variation.tileLightness * strength,
    vertexHue: variation.vertexHue * strength,
    vertexSaturation: variation.vertexSaturation * strength,
    vertexLightness: variation.vertexLightness * strength,
    macroScaleTiles: variation.macroScaleTiles * scale,
  };
}
