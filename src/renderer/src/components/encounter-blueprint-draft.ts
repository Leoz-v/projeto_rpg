import { MAX_COMBATANTS, WORLD_UNITS_PER_CELL, type EncounterBlueprint } from '../../../shared/protocol';

type Variant = EncounterBlueprint['variants'][number];
export const blankEncounterVariant = (): Variant => ({ name: 'Normal', enemies: [], loot: [] });
export const encounterVariantTotal = (variant: Variant) => variant.enemies.reduce((n, row) => n + row.positions.length, 0);

/** Place new slots on a conservative four-cell grid. Existing authored coordinates, gear and loot never change. */
export function resizeEncounterEnemy(variant: Variant, index: number, maximum: number): Variant {
  const row = variant.enemies[index];
  if (!row || !Number.isInteger(maximum) || maximum < 1 || encounterVariantTotal(variant) - row.positions.length + maximum > MAX_COMBATANTS) return variant;
  const positions = row.positions.slice(0, maximum);
  const occupied = variant.enemies.flatMap(enemy => enemy.positions);
  for (let slot = 0; positions.length < maximum; slot++) {
    const point = { x: (slot % 5) * 4 * WORLD_UNITS_PER_CELL, y: Math.floor(slot / 5) * 4 * WORLD_UNITS_PER_CELL };
    if (occupied.some(other => Math.abs(other.x - point.x) < 4 * WORLD_UNITS_PER_CELL && Math.abs(other.y - point.y) < 4 * WORLD_UNITS_PER_CELL)) continue;
    positions.push(point);
    occupied.push(point);
  }
  const min = row.min === row.positions.length ? maximum : Math.min(row.min, maximum);
  return { ...variant, enemies: variant.enemies.map((enemy, i) => i === index ? { ...enemy, min, positions } : enemy) };
}

export function addEncounterEnemy(variant: Variant, monsterId: string, quantity = 1): Variant {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || encounterVariantTotal(variant) + quantity > MAX_COMBATANTS) return variant;
  const index = variant.enemies.findIndex(row => row.monsterId === monsterId && row.equipment.length === 0 && row.quantityFormula === undefined && row.min === row.positions.length);
  const existing = variant.enemies[index];
  if (existing) return resizeEncounterEnemy(variant, index, existing.positions.length + quantity);
  const next = { ...variant, enemies: [...variant.enemies, { monsterId, min: 0, positions: [], equipment: [] }] };
  const resized = resizeEncounterEnemy(next, next.enemies.length - 1, quantity);
  return resized;
}


/** Strip Host-authored roll results from edit intents. The Host retains or
 * invalidates them using the same composition comparison as the visual editor. */
export function editableEncounterBlueprint(blueprint:EncounterBlueprint):EncounterBlueprint {
  return {variants:blueprint.variants.map(({name,enemies,loot})=>({name,enemies,loot}))};
}
