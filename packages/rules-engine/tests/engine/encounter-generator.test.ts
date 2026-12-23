import { describe, expect, it } from 'vitest';
import { encounterBudget, type EncounterCandidate, type EncounterDifficulty, encounterDifficulty, ENVIRONMENTS, generateEncounter, loadSrdCompendium, type Rng, seededRng, SUGGESTED_ENVIRONMENTS } from '../../src';

const srd = loadSrdCompendium().creatures;
const all: EncounterCandidate[] = srd.map(({ id, type, cr, xp }) => ({ id, type, cr, xp }));
/** Como o RNG do Host: um dado sem faces é erro, e não um valor qualquer. */
const strictRng = (seed: number): Rng => {
  const rng = seededRng(seed);
  return { roll: (sides) => { if (sides < 1) throw new RangeError('dado sem faces'); return rng.roll(sides); } };
};
const xpOf = new Map(all.map((each) => [each.id, each]));

describe('generateEncounter', () => {
  it('lands on the asked difficulty at every level, within the SRD guidelines', () => {
    for (let level = 1; level <= 20; level += 1) for (const difficulty of ['low', 'moderate', 'high'] as EncounterDifficulty[]) for (let seed = 1; seed <= 5; seed += 1) {
      const levels = [level, level, level, level];
      const made = generateEncounter(all, levels, difficulty, strictRng(seed * 1000 + level));
      if (!made) throw new Error(`sem encontro: ${level} ${difficulty}`);
      expect(encounterDifficulty(levels, made.xp), `${level} ${difficulty}`).toBe(difficulty);
      expect(made.creatures.reduce((sum, each) => sum + (xpOf.get(each.monsterId)?.xp ?? 0) * each.count, 0)).toBe(made.xp);
      expect(made.creatures.length).toBeLessThanOrEqual(3);
      expect(made.creatures.reduce((sum, each) => sum + each.count, 0)).toBeLessThanOrEqual(8);
      for (const each of made.creatures) {
        const cr = xpOf.get(each.monsterId)?.cr ?? -1;
        expect(cr).toBeGreaterThan(0);
        expect(cr).toBeLessThanOrEqual(level);
      }
    }
  });

  it('respects the CR range, and gives the closest it can when the range is too weak', () => {
    const made = generateEncounter(all, [10, 10], 'high', strictRng(3), { min: 0.125, max: 0.25 });
    if (!made) throw new Error('sem encontro');
    expect(made.creatures.every((each) => { const cr = xpOf.get(each.monsterId)?.cr ?? 9; return cr >= 0.125 && cr <= 0.25; })).toBe(true);
    expect(made.xp).toBe(4 * 50);
    expect(generateEncounter(all, [1], 'low', strictRng(1), { min: 10, max: 20 })).toBeUndefined();
    expect(generateEncounter([], [5], 'low', strictRng(1))).toBeUndefined();
    expect(encounterBudget([1]).low).toBe(50);
  });
});

it('draws from a single creature without rolling an empty list', () => {
  const jelly = all.filter((each) => each.id === 'ochre_jelly');
  for (let seed = 1; seed <= 20; seed += 1) expect(generateEncounter(jelly, [3, 3, 3, 3], 'moderate', strictRng(seed))).toEqual({ creatures: [{ monsterId: 'ochre_jelly', count: 2 }], xp: 900 });
});

describe('suggested environments', () => {
  it('cover every SRD creature, and no other', () => {
    expect([...SUGGESTED_ENVIRONMENTS.keys()].sort()).toEqual(srd.map((each) => each.id).sort());
    for (const [id, environments] of SUGGESTED_ENVIRONMENTS) {
      expect(environments.length, id).toBeGreaterThan(0);
      expect(new Set(environments).size, id).toBe(environments.length);
    }
  });

  it('give every environment something to fight in the four tiers of play', () => {
    for (const environment of ENVIRONMENTS) {
      const here = all.filter((each) => SUGGESTED_ENVIRONMENTS.get(each.id)?.includes(environment));
      const level = [1, 5, 11, 17].filter((lvl) => { const made = generateEncounter(here, [lvl, lvl, lvl, lvl], 'low', strictRng(lvl)); return !made || made.xp < encounterBudget([lvl, lvl, lvl, lvl]).low * 0.3; });
      expect(level, environment).toEqual([]);
    }
  });
});
