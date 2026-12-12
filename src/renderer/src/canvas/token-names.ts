import { WORLD_UNITS_PER_CELL } from '../../../shared/protocol';
import { rectsOverlap, type Rect } from './token-scatter';

/** Preserva o número de monstros homônimos ao encurtar o nome no mapa e na ordem. */
export function splitTokenName(name: string) {
  const suffix = /\s+(\d{1,4})$/u.exec(name.trim());
  const number = suffix?.[1] ?? '';
  const stem = suffix ? name.trim().slice(0, suffix.index) : name.trim();
  const initial = Array.from(stem)[0]?.toLocaleUpperCase('pt-BR') ?? '';
  return { stem, number, mark: initial + number };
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
