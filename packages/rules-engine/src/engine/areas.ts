import type { Area } from '../schemas/area';
import { FEET_PER_SQUARE, type Footprint, type GridCell, spaceSquares } from './space';

/**
 * Áreas de efeito no grid (nota 0098). Um gabarito é a área posicionada no
 * mapa, em quadrados (`1 quadrado = 5 ft`): o centro da Esfera e do Cilindro,
 * a origem e a direção do Cone e da Linha, o canto do Cubo, ou a criatura de
 * onde parte a Emanação. Uma célula está na área se o centro dela está dentro
 * da forma desenhada (o que todos veem no mapa); uma criatura está na área se
 * qualquer célula do espaço dela está (a escolha do usuário).
 *
 * Sem dependências: a tela (mapa) importa este módulo por `rules-engine/areas`.
 */

/** Um ponto no grid, em quadrados (pode ser fracionário: uma interseção, o centro de uma célula). */
export interface GridPoint {
  x: number;
  y: number;
}

export type AreaTemplate =
  /** Esfera ou Cilindro, vistos de cima. */
  | { shape: 'circle'; center: GridPoint; radius: number }
  /** `angle` em radianos (0 aponta para +x); a largura em cada ponto é a distância até a origem. */
  | { shape: 'cone'; origin: GridPoint; angle: number; length: number }
  | { shape: 'line'; origin: GridPoint; angle: number; length: number; width: number }
  /** Alinhado ao grid, a partir do canto superior esquerdo. */
  | { shape: 'square'; corner: GridPoint; size: number }
  /** Em volta do espaço da criatura, sem ele. */
  | { shape: 'emanation'; around: Footprint; radius: number };

/** Meia abertura do Cone: a largura é igual à distância da origem (SRD 5.2.1, "Cone"). */
export const CONE_HALF_ANGLE = Math.atan(0.5);

const EPSILON = 1e-9;
const squares = (feet: number): number => feet / FEET_PER_SQUARE;

/** O centro da célula está dentro do gabarito. */
export function cellInArea(template: AreaTemplate, cell: GridCell): boolean {
  const cx = cell.x + 0.5;
  const cy = cell.y + 0.5;
  switch (template.shape) {
    case 'circle':
      return Math.hypot(cx - template.center.x, cy - template.center.y) <= squares(template.radius) + EPSILON;
    case 'cone': {
      const dx = cx - template.origin.x;
      const dy = cy - template.origin.y;
      const distance = Math.hypot(dx, dy);
      if (distance < EPSILON || distance > squares(template.length) + EPSILON) return false;
      const along = (dx * Math.cos(template.angle) + dy * Math.sin(template.angle)) / distance;
      return along >= Math.cos(CONE_HALF_ANGLE) - EPSILON;
    }
    case 'line': {
      const dx = cx - template.origin.x;
      const dy = cy - template.origin.y;
      const along = dx * Math.cos(template.angle) + dy * Math.sin(template.angle);
      const across = -dx * Math.sin(template.angle) + dy * Math.cos(template.angle);
      return along >= -EPSILON && along <= squares(template.length) + EPSILON && Math.abs(across) <= squares(template.width) / 2 + EPSILON;
    }
    case 'square': {
      const side = squares(template.size);
      return cx >= template.corner.x && cx < template.corner.x + side && cy >= template.corner.y && cy < template.corner.y + side;
    }
    case 'emanation': {
      const { around } = template;
      const side = spaceSquares(around.size);
      const gapX = Math.max(0, around.x - cx, cx - (around.x + side));
      const gapY = Math.max(0, around.y - cy, cy - (around.y + side));
      // O próprio espaço não é da emanação.
      if (gapX === 0 && gapY === 0) return false;
      return Math.hypot(gapX, gapY) <= squares(template.radius) + EPSILON;
    }
  }
}

/** As células do espaço de uma criatura (a Tiny ocupa a célula em que está). */
export function footprintCells(footprint: Footprint): GridCell[] {
  const side = Math.max(1, Math.round(spaceSquares(footprint.size)));
  const x0 = Math.floor(footprint.x);
  const y0 = Math.floor(footprint.y);
  const cells: GridCell[] = [];
  for (let dy = 0; dy < side; dy++) for (let dx = 0; dx < side; dx++) cells.push({ x: x0 + dx, y: y0 + dy });
  return cells;
}

/** A criatura está na área: qualquer célula do espaço dela está dentro. */
export function footprintInArea(template: AreaTemplate, footprint: Footprint): boolean {
  return footprintCells(footprint).some((cell) => cellInArea(template, cell));
}

/** As células cobertas por um gabarito, dentro do mapa (`width` x `height` quadrados). */
export function areaCells(template: AreaTemplate, width: number, height: number): GridCell[] {
  const cells: GridCell[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (cellInArea(template, { x, y })) cells.push({ x, y });
  return cells;
}

/**
 * O gabarito da área posicionada: `at` é o ponto escolhido (o centro da Esfera
 * e do Cilindro, o canto do Cubo, ou o ponto para onde o Cone e a Linha
 * apontam); `from` é quem conjura (de onde partem o Cone, a Linha, a Emanação
 * e o Cubo `self`).
 */
export function placeArea(area: Area, placement: { at: GridPoint; from?: Footprint | undefined }): AreaTemplate {
  const { at, from } = placement;
  const center = from ? { x: from.x + spaceSquares(from.size) / 2, y: from.y + spaceSquares(from.size) / 2 } : at;
  const angle = Math.atan2(at.y - center.y, at.x - center.x);
  switch (area.shape) {
    case 'sphere':
    case 'cylinder':
      return { shape: 'circle', center: at, radius: area.radius };
    case 'cone':
      return { shape: 'cone', origin: edgeToward(center, from, angle), angle, length: area.length };
    case 'line':
      return { shape: 'line', origin: edgeToward(center, from, angle), angle, length: area.length, width: area.width };
    case 'cube':
      return { shape: 'square', corner: area.origin === 'self' && from ? besideSpace(from, angle, area.size) : { x: Math.round(at.x), y: Math.round(at.y) }, size: area.size };
    case 'emanation':
      return from ? { shape: 'emanation', around: from, radius: area.radius } : { shape: 'circle', center: at, radius: area.radius };
  }
}

/** O ponto da borda do espaço de quem conjura na direção do ângulo (o Cone e a Linha começam ali). */
function edgeToward(center: GridPoint, from: Footprint | undefined, angle: number): GridPoint {
  if (!from) return center;
  const half = spaceSquares(from.size) / 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Até a borda do quadrado do espaço, pelo lado que o raio atravessa primeiro.
  const t = half / Math.max(Math.abs(cos), Math.abs(sin));
  return { x: center.x + cos * t, y: center.y + sin * t };
}

/** O canto do Cubo que parte de quem conjura (Thunderwave): encostado no lado do espaço para onde aponta, centrado nele. */
function besideSpace(from: Footprint, angle: number, size: number): GridPoint {
  const side = spaceSquares(from.size);
  const cube = squares(size);
  const offset = Math.round((side - cube) / 2);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  if (Math.abs(cos) >= Math.abs(sin)) return { x: cos > 0 ? from.x + side : from.x - cube, y: from.y + offset };
  return { x: from.x + offset, y: sin > 0 ? from.y + side : from.y - cube };
}
