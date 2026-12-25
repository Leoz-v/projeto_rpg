/** Per-layer terrain appearance. No material IDs or gameplay geometry are changed. */
export interface UnderlayBlendSettings {
  readonly windowSize: number;
  readonly strength: number;
}

export const DEFAULT_UNDERLAY_BLEND: UnderlayBlendSettings = { windowSize: 10, strength: 100 };
export const MAX_UNDERLAY_BLEND_WINDOW = 21;

export const UNDERLAY_BLEND_PRESETS = [
  { id: 'hard', label: 'Sem mescla', description: 'Mantém as cores de cada material.', windowSize: 1, strength: 0 },
  { id: 'subtle', label: 'Sutil', description: 'Bordas discretas, pouco deslocamento de cor.', windowSize: 3, strength: 50 },
  { id: 'natural', label: 'Natural', description: 'Transição curta, preserva manchas menores.', windowSize: 5, strength: 100 },
  { id: 'classic', label: 'Clássico RS2', description: 'Mescla clássica de 10 × 10 células.', windowSize: 10, strength: 100 },
  { id: 'wide', label: 'Difuso', description: 'Transições longas entre regiões de terreno.', windowSize: 17, strength: 100 },
] as const;

export function normalizeUnderlayBlend(raw: unknown): UnderlayBlendSettings {
  const input = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const clamp = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
  return {
    windowSize: clamp(input.windowSize, DEFAULT_UNDERLAY_BLEND.windowSize, 1, MAX_UNDERLAY_BLEND_WINDOW),
    strength: clamp(input.strength, DEFAULT_UNDERLAY_BLEND.strength, 0, 100),
  };
}

export function sameUnderlayBlend(a: UnderlayBlendSettings, b: UnderlayBlendSettings): boolean {
  return a.windowSize === b.windowSize && a.strength === b.strength;
}

/** Even windows preserve the original RS2 bias (+1 on positive axes); odd windows are symmetric. */
export function underlayBlendOffsets(settings: UnderlayBlendSettings): readonly [number, number] {
  const size = settings.strength === 0 ? 1 : settings.windowSize;
  return [-Math.floor((size - 1) / 2), Math.floor(size / 2)];
}
