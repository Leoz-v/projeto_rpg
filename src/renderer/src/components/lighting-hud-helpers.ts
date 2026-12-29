import { formatLength } from '../store/measurements';
import type { LightPreset, MapEnvironment, TimeOfDay, VisionProfile } from 'rules-engine/vision';
import { type AmbientLight, type LightAttachment, type NewMapLightSource, type Point, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';

/**
 * Tipos e auxiliares puros para os controles de iluminação, paredes/portas e visão na mesa (nota 0081).
 */

export type WallTool =
  | 'none'
  | 'wall'
  | 'terrain_wall'
  | 'invisible_wall'
  | 'ethereal_wall'
  | 'window'
  | 'one_way'
  | 'door'
  | 'secret_door'
  | 'convert'
  | 'flip'
  | 'erase'
  | 'height';

export const ENVIRONMENT_LABELS: Record<MapEnvironment, string> = {
  exterior: 'Exterior',
  interior: 'Interior',
};

export const TIME_OF_DAY_LABELS: Record<TimeOfDay, string> = {
  day: 'Dia',
  dawn: 'Amanhecer',
  dusk: 'Entardecer',
  twilight: 'Crepúsculo',
  night: 'Noite',
};

export const AMBIENT_OVERRIDE_LABELS: Record<'auto' | AmbientLight, string> = {
  auto: 'Automática',
  bright: 'Luz clara',
  dim: 'Penumbra',
  darkness: 'Escuridão',
};

/** Arredonda uma coordenada em células para o meio-tile mais próximo (`0.5`), dentro do mapa. */
export function snapWallCoord(cellCoord: number, maxCells: number): number {
  const snapped = Math.round(cellCoord * 2) / 2;
  return Math.max(0, Math.min(maxCells, snapped));
}

export type WallSnapKind = 'endpoint' | 'grid' | 'none';

export interface SnappedWallPoint {
  readonly x: number;
  readonly y: number;
  readonly snapped: WallSnapKind;
}

export interface WallSnapOptions {
  /** Segmentos existentes para atrair pontas e evitar frestas de luz/visão. */
  readonly existingWalls?: readonly { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number }[];
  /** Desativa o ímã (ex.: segurando Shift) para posicionamento 100% livre. */
  readonly disableMagnet?: boolean;
  /** Raio de atração para pontas de paredes existentes, em células. */
  readonly endpointRadius?: number;
  /** Raio de atração para cantos, centros de aresta e centro de célula (`0.5`), em células. */
  readonly gridRadius?: number;
}

const DEFAULT_ENDPOINT_MAGNET_RADIUS = 0.18;
const DEFAULT_GRID_MAGNET_RADIUS = 0.12;

function clampWallAxis(v: number, max: number): number {
  const clamped = Math.max(0, Math.min(max, v));
  return Math.round(clamped * 100) / 100;
}

/**
 * Posicionamento livre de paredes com ímã opcional:
 * 1. Atrai para pontas de paredes existentes dentro de `endpointRadius` (evita frestas de luz/visão).
 * 2. Atrai para cantos, centros de aresta e centro da célula (grade `0.5`) dentro de `gridRadius`.
 * 3. Fora dos raios (ou com `disableMagnet: true`), mantém a coordenada livre arredondada a `0.01` célula.
 */
export function snapWallPoint(
  cellX: number,
  cellY: number,
  width: number,
  height: number,
  options?: WallSnapOptions,
): SnappedWallPoint {
  const freeX = clampWallAxis(cellX, width);
  const freeY = clampWallAxis(cellY, height);
  if (options?.disableMagnet) {
    return { x: freeX, y: freeY, snapped: 'none' };
  }

  const endpointRadius = options?.endpointRadius ?? DEFAULT_ENDPOINT_MAGNET_RADIUS;
  if (options?.existingWalls && endpointRadius > 0) {
    let bestDist = endpointRadius;
    let bestX: number | null = null;
    let bestY: number | null = null;
    for (const w of options.existingWalls) {
      const d1 = Math.hypot(freeX - w.x1, freeY - w.y1);
      if (d1 <= bestDist) {
        bestDist = d1;
        bestX = w.x1;
        bestY = w.y1;
      }
      const d2 = Math.hypot(freeX - w.x2, freeY - w.y2);
      if (d2 <= bestDist) {
        bestDist = d2;
        bestX = w.x2;
        bestY = w.y2;
      }
    }
    if (bestX !== null && bestY !== null) {
      return {
        x: Math.max(0, Math.min(width, bestX)),
        y: Math.max(0, Math.min(height, bestY)),
        snapped: 'endpoint',
      };
    }
  }

  const gridRadius = options?.gridRadius ?? DEFAULT_GRID_MAGNET_RADIUS;
  if (gridRadius > 0) {
    const gx = snapWallCoord(freeX, width);
    const gy = snapWallCoord(freeY, height);
    if (Math.hypot(freeX - gx, freeY - gy) <= gridRadius) {
      return { x: gx, y: gy, snapped: 'grid' };
    }
  }

  return { x: freeX, y: freeY, snapped: 'none' };
}

export type PointLightAttachment = Extract<LightAttachment, { kind: 'point' }>;

/** Converte a posição lógica do canvas em células, rejeitando cliques fora do mapa. */
export function pointLightAttachment(
  world: Point,
  width: number,
  height: number,
): PointLightAttachment | null {
  const x = world.x / WORLD_UNITS_PER_CELL;
  const y = world.y / WORLD_UNITS_PER_CELL;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > width || y > height) return null;
  return { kind: 'point', x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
}

/** Constrói um `NewMapLightSource` a partir de uma predefinição SRD de equipamento ou magia. */
export function buildLightInputFromPreset(
  preset: LightPreset,
  attach: LightAttachment,
  spellLink?: { characterId: string; spellId: string },
): NewMapLightSource {
  return {
    name: preset.name,
    kind: preset.kind,
    enabled: true,
    brightFeet: preset.brightFeet,
    dimFeet: preset.dimFeet,
    darknessFeet: preset.darknessFeet,
    spellLevel: preset.spellLevel,
    angleDeg: preset.angleDeg,
    directionDeg: 0,
    color: preset.color,
    flicker: preset.flicker,
    layer: 'surface',
    elevationFeet: 5,
    attach,
    ...(spellLink ? { spell: spellLink } : {}),
  };
}

export interface CustomLightOptions {
  readonly name: string;
  readonly color: string;
  readonly brightFeet: number;
  readonly dimFeet: number;
  readonly flicker: boolean;
}

export const LIGHT_COLOR_SWATCHES: readonly { readonly label: string; readonly hex: string }[] = [
  { label: 'Tocha', hex: '#ff9442' },
  { label: 'Quente', hex: '#ffd28a' },
  { label: 'Branca', hex: '#fff8e8' },
  { label: 'Gelo', hex: '#6ec6ff' },
  { label: 'Arcana', hex: '#b76eff' },
  { label: 'Esmeralda', hex: '#4dff9e' },
  { label: 'Carmesim', hex: '#ff3d4e' },
];

/** Constrói um `NewMapLightSource` personalizado (luz livre sem objeto ou presa a token). */
export function buildCustomLightInput(options: CustomLightOptions, attach: LightAttachment): NewMapLightSource {
  const color = /^#[0-9a-fA-F]{6}$/.test(options.color.trim()) ? options.color.trim().toLowerCase() : '#ff9442';
  const brightFeet = Math.max(0, Math.min(300, Math.round(options.brightFeet)));
  const dimFeet = Math.max(0, Math.min(300, Math.round(options.dimFeet)));
  return {
    name: options.name.trim().slice(0, 80) || 'Luz',
    kind: 'light',
    enabled: true,
    brightFeet,
    dimFeet,
    darknessFeet: 0,
    spellLevel: null,
    angleDeg: 360,
    directionDeg: 0,
    color,
    flicker: options.flicker,
    layer: 'surface',
    elevationFeet: 5,
    attach,
  };
}

/** Resume o `VisionProfile` calculado pela ficha em linhas legíveis em pt-BR. */
export function formatVisionSummary(profile: VisionProfile): string[] {
  if (profile.blinded) {
    const out = ['Cego (sentidos visuais desativados)'];
    if (profile.blindsightFeet > 0) out.push(`Percepção às Cegas: ${formatLength(profile.blindsightFeet)}`);
    if (profile.tremorsenseFeet > 0) out.push(`Sentido Sísmico: ${formatLength(profile.tremorsenseFeet)}`);
    return out;
  }
  const lines: string[] = [
    profile.normalRangeFeet === null
      ? 'Visão normal: ilimitada (na luz)'
      : `Visão normal: ${formatLength(profile.normalRangeFeet)}`,
  ];
  if (profile.darkvisionFeet > 0) {
    lines.push(`Visão no Escuro: ${formatLength(profile.darkvisionFeet)} (P&B na escuridão)`);
  }
  if (profile.magicalDarknessVisionFeet > 0) {
    lines.push(`Escuridão mágica: ${formatLength(profile.magicalDarknessVisionFeet)}`);
  }
  if (profile.blindsightFeet > 0) {
    lines.push(`Percepção às Cegas: ${formatLength(profile.blindsightFeet)}`);
  }
  if (profile.tremorsenseFeet > 0) {
    lines.push(`Sentido Sísmico: ${formatLength(profile.tremorsenseFeet)}`);
  }
  if (profile.truesightFeet > 0) {
    lines.push(`Visão Verdadeira: ${formatLength(profile.truesightFeet)}`);
  }
  return lines;
}

export interface LightHudTarget {
  kind: 'runtime' | 'prop';
  id: string;
  mapId: string;
}

export function pickLightHudMarker(markers: readonly { target: LightHudTarget; x: number; y: number }[], x: number, y: number): LightHudTarget | null {
  let best: LightHudTarget | null = null;
  let distance = 14;
  for (const marker of markers) {
    const next = Math.hypot(x - marker.x, y - marker.y);
    if (next <= distance) {
      best = marker.target;
      distance = next;
    }
  }
  return best;
}
