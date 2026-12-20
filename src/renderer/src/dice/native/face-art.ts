import { z } from 'zod';
import type { DieKind } from './geometry';

export const faceEffects = {
  sparkles: 'Faíscas', confetti: 'Confete', vortex: 'Vórtice', embers: 'Brasas',
  frost: 'Gelo', shatter: 'Vidro quebrado',
  lightning: 'Relâmpagos', radiance: 'Luz divina', darkness: 'Escuridão', helix: 'Espiral dupla',
} as const;
export type FaceEffect = keyof typeof faceEffects;
const EffectSchema = z.enum(Object.keys(faceEffects) as FaceEffect[]);
export const conditions = {
  maximum: 'Máximo', minimum: 'Mínimo', equal: 'Igual a', atLeast: 'A partir de',
  atMost: 'Até', even: 'Par', odd: 'Ímpar', always: 'Qualquer resultado',
} as const;
export type Condition = keyof typeof conditions;
export const EffectRuleSchema = z.strictObject({
  when: z.enum(Object.keys(conditions) as Condition[]),
  value: z.number().int().min(1).max(100).optional(),
  effect: EffectSchema,
});
export type EffectRule = z.infer<typeof EffectRuleSchema>;
export const MAX_EFFECT_RULES = 4;
export function needsValue(when: Condition) {
  return when === 'equal' || when === 'atLeast' || when === 'atMost';
}

/** Match the Host's physical roll, before splitting a percentile pair or applying a custom score. */
export function triggeredEffect(rules: readonly EffectRule[], roll: number, sides: number): FaceEffect | undefined {
  return rules.find(rule => {
    switch (rule.when) {
      case 'minimum': return roll === 1;
      case 'maximum': return roll === sides;
      case 'equal': return roll === rule.value;
      case 'atLeast': return rule.value !== undefined && roll >= rule.value;
      case 'atMost': return rule.value !== undefined && roll <= rule.value;
      case 'odd': return roll % 2 === 1;
      case 'even': return roll % 2 === 0;
      case 'always': return true;
    }
  })?.effect;
}

// Fixed-size RGBA keeps profile images inert and bounded even when imported.
const size = 42;
const encodedLength = size * size * 4 / 3;
const FaceSchema = z.strictObject({
  glyph: z.string().trim().min(1).max(12).regex(/^[^\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]+$/u).optional(),
  pixels: z.string().length(encodedLength).regex(/^[A-Za-z0-9+/]+$/u).optional(),
  color: z.string().regex(/^#[0-9a-f]{6}$/iu).optional(),
  effect: EffectSchema.optional(),
}).refine(face => !(face.glyph && face.pixels));
export const FaceArtSchema = z.record(z.string().regex(/^(?:[0-9]|1[0-9])$/u), FaceSchema);
export type FaceArt = z.infer<typeof FaceArtSchema>;
export type FaceMark = z.infer<typeof FaceSchema>;

/** The percentile pair shares one design, with ten slots for each physical die. */
export function faceSlot(kind: DieKind, value: number): number {
  if (kind === 'd100') return value / 10;
  if (kind === 'd10ones') return 10 + value;
  return value - 1;
}

export function designSlots(kind: DieKind): number {
  return kind === 'd100' ? 20 : Number(kind.slice(1));
}

export async function readFaceImage(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 4 * 1024 * 1024) {
    throw new Error('Escolha uma imagem PNG, JPEG ou WebP de até 4 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Prévia indisponível.');
    const scale = size / Math.max(bitmap.width, bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, (size - width) / 2, (size - height) / 2, width, height);
    return btoa(String.fromCharCode(...ctx.getImageData(0, 0, size, size).data));
  } finally { bitmap.close(); }
}

export function drawFaceImage(ctx: CanvasRenderingContext2D, pixels: string, extent: number) {
  const canvas = ctx.canvas.ownerDocument.createElement('canvas');
  canvas.width = canvas.height = size;
  const paint = canvas.getContext('2d');
  if (!paint) return;
  const data = paint.createImageData(size, size);
  const bytes = atob(pixels);
  for (let i = 0; i < bytes.length; i++) data.data[i] = bytes.charCodeAt(i);
  paint.putImageData(data, 0, 0);
  ctx.drawImage(canvas, -extent / 2, -extent / 2, extent, extent);
}
