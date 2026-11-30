import { describe, expect, it } from 'vitest';
import { areaCells, cellInArea, footprintInArea, placeArea } from '../../src/engine/areas';
import { AreaSchema } from '../../src/schemas';
import { loadSrdCompendium } from '../../src/srd';

/** Áreas de efeito no grid (nota 0098). Um quadrado = 5 ft. */
const keys = (cells: { x: number; y: number }[]) => cells.map((c) => `${c.x},${c.y}`).sort();

describe('area templates on the grid', () => {
  it('a 20-foot-radius Sphere on an intersection covers the cells whose centers are within 4 squares', () => {
    const t = placeArea({ shape: 'sphere', radius: 20 }, { at: { x: 10, y: 10 } });
    const cells = areaCells(t, 30, 30);
    // Um círculo de raio 4 quadrados: 8 de diâmetro no eixo, cantos cortados.
    expect(cells.some((c) => c.x === 6 && c.y === 9)).toBe(true);
    expect(cells.some((c) => c.x === 5 && c.y === 9)).toBe(false);
    expect(cells.some((c) => c.x === 6 && c.y === 6)).toBe(false);
    expect(cells.length).toBe(52);
  });

  it('a 15-foot Cone from a Medium caster pointing east widens as it goes', () => {
    const t = placeArea({ shape: 'cone', length: 15 }, { at: { x: 20, y: 10.5 }, from: { x: 10, y: 10, size: 'medium' } });
    expect(t).toMatchObject({ shape: 'cone', origin: { x: 11, y: 10.5 } });
    expect(keys(areaCells(t, 30, 30))).toEqual(['11,10', '12,10', '13,10', '13,11', '13,9']);
  });

  it('a 100-foot Line, 5 feet wide, is one cell wide; the caster is outside it', () => {
    const t = placeArea({ shape: 'line', length: 100, width: 5 }, { at: { x: 10.5, y: 0 }, from: { x: 10, y: 25, size: 'medium' } });
    const cells = areaCells(t, 30, 30);
    expect(cells).toHaveLength(20);
    expect(cells.every((c) => c.x === 10 && c.y >= 5 && c.y <= 24)).toBe(true);
  });

  it('a Cube at a point and a Cube from the caster (Thunderwave)', () => {
    expect(areaCells(placeArea({ shape: 'cube', size: 20, origin: 'point' }, { at: { x: 3, y: 4 } }), 30, 30)).toHaveLength(16);
    const thunder = placeArea({ shape: 'cube', size: 15, origin: 'self' }, { at: { x: 0, y: 10.5 }, from: { x: 10, y: 10, size: 'medium' } });
    expect(thunder).toEqual({ shape: 'square', corner: { x: 7, y: 9 }, size: 15 });
    expect(cellInArea(thunder, { x: 10, y: 10 })).toBe(false);
  });

  it('an Emanation surrounds the creature without its own space, also for a Large one', () => {
    const guardians = placeArea({ shape: 'emanation', radius: 15 }, { at: { x: 0, y: 0 }, from: { x: 10, y: 10, size: 'medium' } });
    expect(cellInArea(guardians, { x: 10, y: 10 })).toBe(false);
    expect(cellInArea(guardians, { x: 13, y: 10 })).toBe(true);
    expect(cellInArea(guardians, { x: 14, y: 10 })).toBe(false);
    const big = placeArea({ shape: 'emanation', radius: 5 }, { at: { x: 0, y: 0 }, from: { x: 10, y: 10, size: 'large' } });
    expect(areaCells(big, 30, 30)).toHaveLength(12);
  });

  it('a creature is in the area if any cell of its space is', () => {
    const t = placeArea({ shape: 'sphere', radius: 5 }, { at: { x: 10, y: 10 } });
    expect(footprintInArea(t, { x: 10, y: 10, size: 'medium' })).toBe(true);
    expect(footprintInArea(t, { x: 11, y: 11, size: 'large' })).toBe(false);
    expect(footprintInArea(t, { x: 10.5, y: 10.5, size: 'large' })).toBe(true);
  });

  it('the schema', () => {
    expect(AreaSchema.safeParse({ shape: 'line', length: 60, width: 10 }).success).toBe(true);
    expect(AreaSchema.safeParse({ shape: 'cone', length: 0 }).success).toBe(false);
    expect(AreaSchema.safeParse({ shape: 'cube', size: 10 }).success).toBe(false);
  });
});

describe('areas in the compendium (note 0098)', () => {
  const srd = loadSrdCompendium();
  const spell = (id: string) => srd.spells.find((s) => s.id === id)?.area;
  const action = (monster: string, id: string) => {
    const a = srd.creatures.find((c) => c.id === monster)?.actions.find((x) => x.id === id);
    return a?.kind === 'save' ? a.area : undefined;
  };

  it('spells read the area from the text', () => {
    expect(spell('fireball')).toEqual({ shape: 'sphere', radius: 20 });
    expect(spell('burning_hands')).toEqual({ shape: 'cone', length: 15 });
    expect(spell('lightning_bolt')).toEqual({ shape: 'line', length: 100, width: 5 });
    expect(spell('flame_strike')).toEqual({ shape: 'cylinder', radius: 10, height: 40 });
    expect(spell('thunderwave')).toEqual({ shape: 'cube', size: 15, origin: 'self' });
    expect(spell('spirit_guardians')).toEqual({ shape: 'emanation', radius: 15 });
    expect(spell('meteor_swarm')).toEqual({ shape: 'sphere', radius: 40, count: 4 });
    // O tamanho de um objeto não é área.
    expect(spell('minor_illusion')).toBeUndefined();
  });

  it('monster saves read the area of the target clause', () => {
    expect(action('adult_red_dragon', 'fire_breath')).toEqual({ shape: 'cone', length: 60 });
    expect(action('ancient_black_dragon', 'acid_breath')).toEqual({ shape: 'line', length: 90, width: 10 });
    expect(action('goblin_warrior', 'scimitar')).toBeUndefined();
  });

  it('every structured spell that hits "each creature in" an area has one', () => {
    const missing = srd.spells.filter((s) => s.resolution.some((p) => p.kind === 'save') && /each creature in a \d+-foot/i.test(s.description) && !s.area).map((s) => s.id);
    expect(missing).toEqual([]);
  });
});
