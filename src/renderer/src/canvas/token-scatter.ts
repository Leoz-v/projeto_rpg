import { spaceSquares } from 'rules-engine/space';
import { type Point, type Token, WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { tokenSide } from './geometry';

/**
 * Deslocamento visual para tokens que compartilham o mesmo espaço no grid,
 * adaptado da lógica do módulo Foundry VTT `z-scatter`.
 *
 * Opera apenas sobre a posição visual (em unidades lógicas do mundo,
 * `1 célula = 100`), sem alterar `token.position` no estado da sessão.
 */

export const DEFAULT_SCATTER = 0.3;
const MAX_ITERATIONS = 8;
const PADDING = 2;
const BASE_ROTATION = Math.PI / 4;
const POSITION_EPSILON = 0.51;

export type ScatterToken = Pick<Token, 'id' | 'name' | 'position' | 'size' | 'elevation'>;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ScatterOptions<T extends ScatterToken = ScatterToken> {
  /** Fração do tamanho do token usada como deslocamento inicial e limite (padrão: `0.3`). */
  scatter?: number;
  /** Ignora tokens mortos para que não espalhem nem sejam espalhados (padrão: `true`). */
  ignoreDead?: boolean;
  /** Ignora tokens posicionados fora do encaixe do grid (padrão: `true`). */
  ignoreMisaligned?: boolean;
  /** Quando `true`, espalha tokens mesmo em elevações diferentes (padrão: `false`). */
  ignoreElevation?: boolean;
  /** Quando `true`, permite que tokens de tamanhos diferentes se espalhem entre si (padrão: `true`). */
  collideDifferentSizes?: boolean;
  /** Quando `true`, só espalha tokens com exatamente a mesma coordenada `(x, y)` (padrão: `false`). */
  samePositionOnly?: boolean;
  /** Predicado opcional para identificar tokens mortos. */
  isDead?: (token: T) => boolean;
}

export function getTokenRect(token: Pick<ScatterToken, 'position' | 'size'>): Rect {
  const side = tokenSide(token.size);
  return {
    x: token.position.x,
    y: token.position.y,
    width: side,
    height: side,
  };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function nearlyEqual(a: number, b: number, epsilon = POSITION_EPSILON): boolean {
  return Math.abs(a - b) <= epsilon;
}

function isCoordinateAligned(value: number, step: number): boolean {
  const remainder = ((value % step) + step) % step;
  return nearlyEqual(remainder, 0) || nearlyEqual(remainder, step);
}

/** Verifica se o token está alinhado ao passo do grid do seu tamanho (meia célula para Miúdo, 1 célula para os demais). */
export function isTokenAligned(token: Pick<ScatterToken, 'position' | 'size'>): boolean {
  const step = Math.min(tokenSide(token.size), WORLD_UNITS_PER_CELL);
  return isCoordinateAligned(token.position.x, step) && isCoordinateAligned(token.position.y, step);
}

function sameDimensions(a: Pick<ScatterToken, 'size'>, b: Pick<ScatterToken, 'size'>): boolean {
  return spaceSquares(a.size) === spaceSquares(b.size);
}

function tokenSortKey(token: ScatterToken): string {
  return token.id || token.name || `${token.position.x},${token.position.y},${token.size}`;
}

function sortTokens<T extends ScatterToken>(tokens: readonly T[]): T[] {
  return [...tokens].sort((a, b) => tokenSortKey(a).localeCompare(tokenSortKey(b)));
}

/**
 * Agrupa tokens que colidem em componentes conexos (apenas grupos com 2+ tokens),
 * ordenados de forma determinística pelo identificador.
 */
export function buildCollisionGroups<T extends ScatterToken>(
  tokens: readonly T[],
  options: Pick<ScatterOptions, 'ignoreElevation' | 'collideDifferentSizes' | 'samePositionOnly'> = {},
): T[][] {
  const ignoreElevation = options.ignoreElevation ?? false;
  const collideDifferentSizes = options.collideDifferentSizes ?? true;
  const samePositionOnly = options.samePositionOnly ?? false;

  const groups: T[][] = [];
  const visited = new Set<T>();
  const collisionMap = new Map<T, Set<T>>();

  for (const token of tokens) {
    collisionMap.set(token, new Set());
  }

  for (let i = 0; i < tokens.length; i++) {
    const a = tokens[i];
    if (!a) continue;
    for (let j = i + 1; j < tokens.length; j++) {
      const b = tokens[j];
      if (!b) continue;
      if (!ignoreElevation && a.elevation !== b.elevation) continue;
      if (!collideDifferentSizes && !sameDimensions(a, b)) continue;
      if (samePositionOnly) {
        if (a.position.x !== b.position.x || a.position.y !== b.position.y) continue;
      } else if (!rectsOverlap(getTokenRect(a), getTokenRect(b))) {
        continue;
      }

      collisionMap.get(a)?.add(b);
      collisionMap.get(b)?.add(a);
    }
  }

  for (const token of tokens) {
    if (visited.has(token)) continue;

    const group: T[] = [];
    const stack: T[] = [token];
    visited.add(token);

    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) continue;
      group.push(current);

      for (const neighbor of collisionMap.get(current) ?? []) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        stack.push(neighbor);
      }
    }

    if (group.length > 1) groups.push(sortTokens(group));
  }

  return groups;
}

function getBounds(rects: readonly Rect[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const rect of rects) {
    if (rect.x < minX) minX = rect.x;
    if (rect.y < minY) minY = rect.y;
    if (rect.x + rect.width > maxX) maxX = rect.x + rect.width;
    if (rect.y + rect.height > maxY) maxY = rect.y + rect.height;
  }
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function centerOf(rect: Rect): Point {
  return {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  };
}

function normalize(offset: Point): Point {
  const length = Math.hypot(offset.x, offset.y);
  if (length === 0) return { x: 0, y: 0 };
  return {
    x: offset.x / length,
    y: offset.y / length,
  };
}

function shiftedRect(rect: Rect, offset: Point): Rect {
  return {
    x: rect.x + offset.x,
    y: rect.y + offset.y,
    width: rect.width,
    height: rect.height,
  };
}

function getSeparation(a: Rect, b: Rect, i: number, j: number): Point {
  const aCenter = centerOf(a);
  const bCenter = centerOf(b);
  const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);

  if (overlapX < overlapY) {
    const direction = bCenter.x === aCenter.x ? (j > i ? 1 : -1) : Math.sign(bCenter.x - aCenter.x);
    return { x: direction * (overlapX + PADDING), y: 0 };
  }

  const direction = bCenter.y === aCenter.y ? (j > i ? 1 : -1) : Math.sign(bCenter.y - aCenter.y);
  return { x: 0, y: direction * (overlapY + PADDING) };
}

function tokenAreaSquares(token: Pick<ScatterToken, 'size'>): number {
  const sq = spaceSquares(token.size);
  return Math.max(sq * sq, 0.25);
}

function clampOffset(token: Pick<ScatterToken, 'size'>, offset: Point, scatter: number): Point {
  const sq = spaceSquares(token.size);
  const max = WORLD_UNITS_PER_CELL * scatter * Math.max(1, sq) * 1.5;
  const length = Math.hypot(offset.x, offset.y);
  if (length <= max || length === 0) return offset;
  return {
    x: (offset.x / length) * max,
    y: (offset.y / length) * max,
  };
}

/**
 * Calcula os deslocamentos visuais (em unidades lógicas do mundo) para um grupo
 * de tokens em colisão: parte de uma distribuição radial a partir do centro do
 * grupo e refina com separação iterativa ponderada pela área de cada token.
 */
export function calculateGroupOffsets(group: readonly ScatterToken[], scatter = DEFAULT_SCATTER): Map<string, Point> {
  const offsets = new Map<string, Point>();
  if (group.length < 2) return offsets;

  const rects = group.map((token) => getTokenRect(token));
  const bounds = getBounds(rects);
  const groupCenter = centerOf(bounds);
  const angleStep = (Math.PI * 2) / group.length;

  for (let i = 0; i < group.length; i++) {
    const token = group[i];
    const rect = rects[i];
    if (!token || !rect) continue;
    const center = centerOf(rect);
    let direction = normalize({
      x: center.x - groupCenter.x,
      y: center.y - groupCenter.y,
    });

    if (direction.x === 0 && direction.y === 0) {
      direction = {
        x: Math.sin(angleStep * i + BASE_ROTATION),
        y: Math.cos(angleStep * i + BASE_ROTATION),
      };
    }

    const sizeFactor = Math.max(spaceSquares(token.size), 0.5);
    offsets.set(token.id, {
      x: direction.x * scatter * sizeFactor * WORLD_UNITS_PER_CELL,
      y: direction.y * scatter * sizeFactor * WORLD_UNITS_PER_CELL,
    });
  }

  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    let changed = false;

    for (let i = 0; i < group.length; i++) {
      const a = group[i];
      const baseRectA = rects[i];
      if (!a || !baseRectA) continue;

      for (let j = i + 1; j < group.length; j++) {
        const b = group[j];
        const baseRectB = rects[j];
        if (!b || !baseRectB) continue;

        const aOffset = offsets.get(a.id);
        const bOffset = offsets.get(b.id);
        if (!aOffset || !bOffset) continue;

        const aRect = shiftedRect(baseRectA, aOffset);
        const bRect = shiftedRect(baseRectB, bOffset);
        if (!rectsOverlap(aRect, bRect)) continue;

        const push = getSeparation(aRect, bRect, i, j);
        const aArea = tokenAreaSquares(a);
        const bArea = tokenAreaSquares(b);
        const totalArea = aArea + bArea;
        const aWeight = bArea / totalArea;
        const bWeight = aArea / totalArea;

        const nextA = clampOffset(a, { x: aOffset.x - push.x * aWeight, y: aOffset.y - push.y * aWeight }, scatter);
        const nextB = clampOffset(b, { x: bOffset.x + push.x * bWeight, y: bOffset.y + push.y * bWeight }, scatter);

        offsets.set(a.id, nextA);
        offsets.set(b.id, nextB);
        changed = true;
      }
    }

    if (!changed) break;
  }

  return offsets;
}

/**
 * Calcula o mapa `tokenId -> deslocamento visual` para todos os tokens visíveis
 * na cena atual. Tokens isolados não entram no mapa (deslocamento `{ x: 0, y: 0 }`).
 */
export function calculateTokenScatterOffsets<T extends ScatterToken>(
  tokens: readonly T[],
  options: ScatterOptions<T> = {},
): Map<string, Point> {
  const scatter = options.scatter ?? DEFAULT_SCATTER;
  const ignoreDead = options.ignoreDead ?? true;
  const ignoreMisaligned = options.ignoreMisaligned ?? true;
  const isDead = options.isDead;

  const candidates = tokens.filter((token) => {
    if (ignoreDead && isDead?.(token)) return false;
    if (ignoreMisaligned && !isTokenAligned(token)) return false;
    return true;
  });

  const groups = buildCollisionGroups(candidates, options);
  const result = new Map<string, Point>();

  for (const group of groups) {
    const groupOffsets = calculateGroupOffsets(group, scatter);
    for (const [id, offset] of groupOffsets) {
      result.set(id, offset);
    }
  }

  return result;
}
