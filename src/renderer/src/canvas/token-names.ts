import { WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { rectsOverlap, type Rect } from './token-scatter';

/** Fontes e métricas de texto de token compartilhadas entre o mapa 2D e o 3D. */
export const TOKEN_INITIAL_FONT = 'Girassol';
export const TOKEN_NAME_FONT = 'Signika Negative';
export const TOKEN_NAME_FONT_SIZE = 23;
/** Abaixo disto na tela o nome não se lê: some, menos no selecionado e no da vez, que crescem até aqui. */
export const TOKEN_MIN_NAME_PX = 10;

/** Preserva o número de monstros homônimos ao encurtar o nome no mapa e na ordem. */
export function splitTokenName(name: string) {
  const suffix = /\s+(\d{1,4})$/u.exec(name.trim());
  const number = suffix?.[1] ?? '';
  const stem = suffix ? name.trim().slice(0, suffix.index) : name.trim();
  const initial = Array.from(stem)[0]?.toLocaleUpperCase('pt-BR') ?? '';
  return { stem, number, mark: initial + number };
}

export interface ScalableLabel {
  text: string;
  readonly width: number;
  scale: { set(value: number): void };
}

/** Encurta e ajusta o rótulo de nome para caber na largura da base do token (`side`). */
export function fitTokenNameLabel(label: ScalableLabel, name: string, hidden: boolean, side: number): number {
  const maxWidth = side - 4;
  if (label.width > maxWidth) {
    const { stem, number } = splitTokenName(name);
    const suffix = number ? ` ${number}` : '';
    const prefix = Array.from(stem).slice(0, Math.max(2, Math.floor(side / 13) - suffix.length));
    do {
      prefix.pop();
      label.text = `${prefix.join('')}…${suffix}${hidden ? ' (oculto)' : ''}`;
    } while (prefix.length > 1 && label.width > maxWidth);
    if (label.width > maxWidth) {
      const scale = maxWidth / label.width;
      label.scale.set(scale);
      return scale;
    }
  }
  return 1;
}

/**
 * Visibilidade e escala na tela do rótulo sob o token (nota 0395):
 * some quando ficaria menor que `TOKEN_MIN_NAME_PX` ou coberto por outro token,
 * exceto no selecionado e no combatente da vez.
 */
export function resolveTokenNameLabel(opts: {
  allowed: boolean;
  important: boolean;
  covered: boolean;
  cellScreenPx: number;
  baseScale: number;
}): { visible: boolean; scale: number } {
  const zoom = opts.cellScreenPx / WORLD_UNITS_PER_CELL;
  const size = TOKEN_NAME_FONT_SIZE * zoom;
  const visible = opts.allowed && (size >= TOKEN_MIN_NAME_PX || opts.important) && (opts.important || !opts.covered);
  const scale = opts.baseScale * Math.max(zoom, TOKEN_MIN_NAME_PX / TOKEN_NAME_FONT_SIZE);
  return { visible, scale };
}

/** Versão em coordenadas de tela (para a câmera 3D, em qualquer rotação): esconde rótulos que invadem outro token. */
export function coveredScreenLabels(items: readonly { id: string; body: Rect; label: Rect }[]): Set<string> {
  const covered = new Set<string>();
  for (const item of items) {
    for (const other of items) {
      if (other.id !== item.id && rectsOverlap(item.label, other.body)) {
        covered.add(item.id);
        break;
      }
    }
  }
  return covered;
}

/** Indexa só os tokens visíveis. Os rótulos ocupam a largura da base de cada peça. */
export function coveredLabels(pieces: readonly (Rect & { id: string })[], gap: number, height: number) {
  const buckets = new Map<string, typeof pieces[number][]>();
  const keys = (rect: Rect) => {
    const cells: string[] = [];
    for (let x = Math.floor(rect.x / WORLD_UNITS_PER_CELL); x < (rect.x + rect.width) / WORLD_UNITS_PER_CELL; x++) {
      for (let y = Math.floor(rect.y / WORLD_UNITS_PER_CELL); y < (rect.y + rect.height) / WORLD_UNITS_PER_CELL; y++) {
        cells.push(`${x},${y}`);
      }
    }
    return cells;
  };
  for (const piece of pieces) {
    for (const key of keys(piece)) {
      const bucket = buckets.get(key);
      if (bucket) bucket.push(piece);
      else buckets.set(key, [piece]);
    }
  }
  const covered = new Set<string>();
  for (const piece of pieces) {
    const label = { x: piece.x, y: piece.y + piece.height + gap, width: piece.width, height };
    if (keys(label).some((key) => buckets.get(key)?.some((other) => rectsOverlap(label, other)))) covered.add(piece.id);
  }
  return covered;
}
