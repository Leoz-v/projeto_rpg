import { describe, expect, it } from 'vitest';
import { addEncounterEnemy, resizeEncounterEnemy } from './encounter-blueprint-draft';
import { EncounterBlueprintSchema, MAX_COMBATANTS, type EncounterBlueprint } from '../../../shared/protocol';

type Variant = EncounterBlueprint['variants'][number];
const blank: Variant = { name: 'Patrulha', enemies: [], loot: [] };
describe('encounter roster drafts', () => {
  it('groups repeated compendium creatures and keeps fixed counts fixed', () => {
    const first = addEncounterEnemy(blank, 'goblin_warrior');
    const next = addEncounterEnemy(first, 'goblin_warrior');
    expect(next.enemies).toEqual([{ monsterId: 'goblin_warrior', min: 2, positions: [{ x: 0, y: 0 }, { x: 400, y: 0 }], equipment: [] }]);
    expect(first.enemies[0]?.min).toBe(1);
    expect(EncounterBlueprintSchema.safeParse({ variants: [next] }).success).toBe(true);
  });
  it('preserves authored offsets, equipment, loot and random-range minimum when expanding', () => {
    const input: Variant = { name: 'Completo', loot: [{ itemId: 'dagger', quantity: 1, chance: 30 }],
      enemies: [{ monsterId: 'goblin_warrior', min: 0, positions: [{ x: 100, y: 200 }], equipment: [{ itemId: 'dagger', quantity: 1, equipped: true }] },
        { monsterId: 'wolf', min: 1, positions: [{ x: 600, y: 0 }], equipment: [] }] };
    const next = resizeEncounterEnemy(input, 0, 3);
    expect(next.enemies[0]?.min).toBe(0);
    expect(next.enemies[0]?.positions[0]).toEqual({ x: 100, y: 200 });
    expect(next.enemies[0]?.equipment).toEqual(input.enemies[0]?.equipment);
    expect(next.enemies[1]).toEqual(input.enemies[1]);
    expect(next.loot).toEqual(input.loot);
    expect(input.enemies[0]?.positions).toHaveLength(1);
  });
  it('adds explicit creature quantities without altering a variable or equipped group',()=>{
    const variable={monsterId:'goblin_warrior',quantityFormula:'1d4',min:1,positions:[{x:0,y:0},{x:400,y:0},{x:800,y:0},{x:1200,y:0}],equipment:[]};
    const input={...blank,enemies:[variable]};
    const next=addEncounterEnemy(input,'goblin_warrior',2);
    expect(next.enemies[0]).toEqual(variable);
    expect(next.enemies[1]).toEqual({monsterId:'goblin_warrior',min:2,positions:[{x:1600,y:0},{x:0,y:400}],equipment:[]});
    expect(EncounterBlueprintSchema.safeParse({variants:[next]}).success).toBe(true);
    expect(addEncounterEnemy(input,'wolf',0)).toBe(input);
    expect(addEncounterEnemy(input,'wolf',MAX_COMBATANTS)).toBe(input);
  });
  it('enforces the aggregate maximum and never rewrites invalid edits', () => {
    const full = resizeEncounterEnemy(addEncounterEnemy(blank, 'goblin_warrior'), 0, MAX_COMBATANTS);
    expect(full.enemies[0]?.positions).toHaveLength(MAX_COMBATANTS);
    expect(addEncounterEnemy(full, 'wolf')).toBe(full);
    expect(resizeEncounterEnemy(full, 0, MAX_COMBATANTS + 1)).toBe(full);
    expect(resizeEncounterEnemy(full, 0, 0)).toBe(full);
  });
});
