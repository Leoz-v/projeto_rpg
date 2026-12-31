import type { PlacedPropSnapshot } from '../render/assetManager';
import { fitsPlacement } from '../render/modelScalePolicy';
import { heightUnitsToFeet, MIN_PROP_OFFSET_FEET, MAX_PROP_OFFSET_FEET } from '../terrain/constants';
import type { TerrainGrid } from '../terrain/terrainGrid';
import type { PropPositionSnapshot } from './multiSelect';

export const arrangements = {
  alignX: { label: 'Alinhar X', minimum: 2 },
  alignZ: { label: 'Alinhar Z', minimum: 2 },
  distributeX: { label: 'Distribuir X', minimum: 3 },
  distributeZ: { label: 'Distribuir Z', minimum: 3 },
  matchElevation: { label: 'Igualar elevação', minimum: 2 },
  ground: { label: 'Colocar no chão', minimum: 1 },
} as const;

export type Arrangement = keyof typeof arrangements;

export function planArrangement(
  operation: Arrangement,
  selected: readonly PlacedPropSnapshot[],
  primaryId: string | null,
  grid: TerrainGrid,
  centered: boolean,
): { error: string } | { changes: PlacedPropSnapshot[] } {
  const primary = selected.find(p => p.id === primaryId);
  if (!primary || selected.length < arrangements[operation].minimum) {
    return { error: 'Selecione os objetos e defina o principal com Shift+clique.' };
  }

  const changes: PlacedPropSnapshot[] = [];
  if (operation === 'matchElevation' || operation === 'ground') {
    const ground = (p: PropPositionSnapshot) => heightUnitsToFeet(grid.sampleHeightAtTileCoord(p.tileX, p.tileZ));
    const level = operation === 'ground' ? 0 : ground(primary) + primary.yOffsetFeet;
    for (const p of selected) {
      if (operation === 'matchElevation' && p === primary) continue;
      const yOffsetFeet = operation === 'ground' ? 0 : level - ground(p);
      if (!Number.isFinite(yOffsetFeet) || yOffsetFeet < MIN_PROP_OFFSET_FEET || yOffsetFeet > MAX_PROP_OFFSET_FEET) {
        return { error: `A elevação necessária está fora do intervalo de ${MIN_PROP_OFFSET_FEET} a ${MAX_PROP_OFFSET_FEET} ft.` };
      }
      if (p.yOffsetFeet !== yOffsetFeet) changes.push({ ...p, yOffsetFeet });
    }
    return { changes };
  }

  const axis = operation === 'alignX' || operation === 'distributeX' ? 'tileX' : 'tileZ';
  if (operation === 'alignX' || operation === 'alignZ') {
    for (const p of selected) {
      if (p[axis] !== primary[axis]) changes.push({ ...p, [axis]: primary[axis] });
    }
  } else {
    const ordered = [...selected].sort((a, b) => a[axis] - b[axis] || a.id.localeCompare(b.id));
    const start = ordered[0]![axis];
    const step = (ordered[ordered.length - 1]![axis] - start) / (ordered.length - 1);
    if (!(step > 0)) return { error: 'Afaste os extremos no eixo escolhido antes de distribuir.' };
    for (let i = 1; i < ordered.length - 1; i++) {
      const p = ordered[i]!;
      const position = start + step * i;
      if (p[axis] !== position) changes.push({ ...p, [axis]: position });
    }
  }
  if (changes.some(p => !fitsPlacement(grid, centered, p.entry, p.rotationDegrees, p.tileX, p.tileZ))) {
    return { error: 'O grupo não cabe nessa posição.' };
  }
  return { changes };
}
