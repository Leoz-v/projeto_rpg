import { z } from 'zod';
import { UuidSchema } from '../protocol/common';
import { MAX_MAP_CELLS } from '../protocol/constants';

/**
 * Schemas e tipos de colisão e oclusão (paredes, portas, janelas e terreno).
 * Módulo puro sem dependências de Node, Electron, React ou PixiJS (nota 0081).
 */

export const MapLayerSchema = z.enum(['surface', 'interior']);
export type MapLayer = z.infer<typeof MapLayerSchema>;

export const WallKindSchema = z.enum([
  'wall',
  'door',
  'secret_door',
  'window',
  'terrain_wall',
  'invisible_wall',
  'ethereal_wall',
  'one_way',
]);
export type WallKind = z.infer<typeof WallKindSchema>;

export const WallSourceSchema = z.enum(['manual', 'baked_3d']);
export type WallSource = z.infer<typeof WallSourceSchema>;

export const WallCoordSchema = z.number().min(0).max(MAX_MAP_CELLS);

export const WallSegmentSchema = z.strictObject({
  id: UuidSchema,
  x1: WallCoordSchema,
  y1: WallCoordSchema,
  x2: WallCoordSchema,
  y2: WallCoordSchema,
  kind: WallKindSchema,
  open: z.boolean().default(false),
  locked: z.boolean().default(false),
  layer: MapLayerSchema.default('surface'),
  heightFeet: z.number().min(0).max(200).optional(),
  source: WallSourceSchema.default('manual'),
});
export type WallSegment = z.infer<typeof WallSegmentSchema>;

export const NewWallSegmentSchema = z.strictObject({
  x1: WallCoordSchema,
  y1: WallCoordSchema,
  x2: WallCoordSchema,
  y2: WallCoordSchema,
  kind: WallKindSchema,
  open: z.boolean().optional(),
  locked: z.boolean().optional(),
  layer: MapLayerSchema.optional(),
  heightFeet: z.number().min(0).max(200).optional(),
  source: WallSourceSchema.optional(),
});
export type NewWallSegment = z.infer<typeof NewWallSegmentSchema>;

export function wallIsDoor(w: Pick<WallSegment, 'kind'>): boolean {
  return w.kind === 'door' || w.kind === 'secret_door';
}

export function wallBlocksVision(w: Pick<WallSegment, 'kind' | 'open'>): boolean {
  return (
    w.kind === 'wall' ||
    w.kind === 'terrain_wall' ||
    w.kind === 'ethereal_wall' ||
    w.kind === 'one_way' ||
    (wallIsDoor(w) && !w.open)
  );
}

export function wallBlocksLight(w: Pick<WallSegment, 'kind' | 'open'>): boolean {
  return (
    w.kind === 'wall' ||
    w.kind === 'terrain_wall' ||
    w.kind === 'ethereal_wall' ||
    w.kind === 'one_way' ||
    (wallIsDoor(w) && !w.open)
  );
}

export function wallBlocksMovement(w: Pick<WallSegment, 'kind' | 'open'>): boolean {
  return (
    w.kind === 'wall' ||
    w.kind === 'terrain_wall' ||
    w.kind === 'invisible_wall' ||
    w.kind === 'window' ||
    w.kind === 'one_way' ||
    (wallIsDoor(w) && !w.open)
  );
}

/** Paredes sólidas, janelas e portas fechadas bloqueiam som (Hearing; 1-para-1 com `vision-5e`). */
export function wallBlocksSound(w: Pick<WallSegment, 'kind' | 'open'>): boolean {
  return (
    w.kind === 'wall' ||
    w.kind === 'terrain_wall' ||
    w.kind === 'window' ||
    w.kind === 'one_way' ||
    (wallIsDoor(w) && !w.open)
  );
}

/**
 * Para paredes `one_way`, o lado esquerdo do segmento dirigido `(x1, y1) → (x2, y2)` (produto vetorial `< 0`
 * em coordenadas de tela/mapa com `+Y` para baixo) é o lado transparente (pode ver através);
 * o lado direito (`>= 0`) é bloqueado. Para os demais tipos, bloqueia dos dois lados.
 */
export function wallBlocksFromPoint(
  w: Pick<WallSegment, 'x1' | 'y1' | 'x2' | 'y2' | 'kind'>,
  origin: { readonly x: number; readonly y: number },
): boolean {
  if (w.kind !== 'one_way') return true;
  const cross = (w.x2 - w.x1) * (origin.y - w.y1) - (w.y2 - w.y1) * (origin.x - w.x1);
  return cross >= 0;
}

/** Direção invertida para `Hearing` em paredes `one_way` (1-para-1 com `EDGE_DIRECTION_MODES.REVERSED` em `vision-5e`). */
export function wallBlocksSoundFromPoint(
  w: Pick<WallSegment, 'x1' | 'y1' | 'x2' | 'y2' | 'kind'>,
  origin: { readonly x: number; readonly y: number },
): boolean {
  if (w.kind !== 'one_way') return true;
  const cross = (w.x2 - w.x1) * (origin.y - w.y1) - (w.y2 - w.y1) * (origin.x - w.x1);
  return cross < 0;
}
