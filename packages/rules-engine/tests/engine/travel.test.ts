import { describe, expect, it } from 'vitest';
import { extendedTravelDcs, exertionPerHour, maxTravelPace, TERRAIN_NAME, TRAVEL, TRAVEL_CHECK, travelMiles, travelPaceCheck, travelSetupProblem, travelTerrain } from '../../src';
import type { TravelSetup } from '../../src/schemas';

/** Viagem (nota 0134). */

const setup = (over: Partial<TravelSetup> = {}): TravelSetup => ({
  terrainId: 'forest',
  mode: { kind: 'pace', pace: 'normal' },
  road: false,
  flying: false,
  slower: false,
  gear: false,
  highAltitude: false,
  ...over,
});

describe('travel (note 0134)', () => {
  it('imports the pace and terrain tables from the SRD', () => {
    expect(TRAVEL.paces.map((p) => [p.pace, p.perMinuteFeet, p.perHourMiles, p.perDayMiles])).toEqual([
      ['fast', 400, 4, 30],
      ['normal', 300, 3, 24],
      ['slow', 200, 2, 18],
    ]);
    expect(TRAVEL.terrains).toHaveLength(11);
    expect(travelTerrain('mountain')).toMatchObject({ maxPace: 'slow', encounterDistance: '4d10', foragingDc: 20, navigationDc: 15, searchDc: 20 });
    expect(travelTerrain('waterborne')?.maxPace).toBe('special');
    // Cada terreno tem o nome em pt-BR.
    expect(TRAVEL.terrains.filter((t) => !TERRAIN_NAME[t.id])).toEqual([]);
  });

  it('limits the pace by terrain, roads, flying, slower travelers and arctic gear', () => {
    expect(maxTravelPace(setup())).toBe('normal');
    expect(maxTravelPace(setup({ road: true }))).toBe('fast');
    expect(maxTravelPace(setup({ terrainId: 'swamp', road: true }))).toBe('normal');
    expect(maxTravelPace(setup({ terrainId: 'mountain', flying: true }))).toBe('fast');
    expect(maxTravelPace(setup({ terrainId: 'grassland', flying: true, slower: true }))).toBe('slow');
    expect(maxTravelPace(setup({ terrainId: 'arctic' }))).toBe('normal');
    expect(maxTravelPace(setup({ terrainId: 'arctic', gear: true }))).toBe('fast');
    expect(maxTravelPace(setup({ terrainId: 'waterborne' }))).toBeNull();
    expect(travelSetupProblem(setup({ mode: { kind: 'pace', pace: 'fast' } }))).toBe('O ritmo máximo aqui é Normal');
    expect(travelSetupProblem(setup({ terrainId: 'waterborne' }))).toContain('navio');
    expect(travelSetupProblem(setup({ terrainId: 'waterborne', mode: { kind: 'vessel', itemId: 'keelboat', name: 'Keelboat', mph: 1 } }))).toBeUndefined();
  });

  it('computes the miles of a day by pace, special movement and vessel', () => {
    expect(travelMiles({ kind: 'pace', pace: 'normal' }, 8)).toBe(24);
    expect(travelMiles({ kind: 'pace', pace: 'fast' }, 8)).toBe(30);
    expect(travelMiles({ kind: 'pace', pace: 'fast' }, 3)).toBe(12);
    expect(travelMiles({ kind: 'pace', pace: 'fast' }, 10)).toBe(38);
    // Montados: a hora de galope dobra.
    expect(travelMiles({ kind: 'pace', pace: 'normal' }, 8, 1)).toBe(27);
    // Wind Walk (300 ft): 30 milhas por hora; 240 no dia, 320 Rápido, 160 Lento.
    expect(travelMiles({ kind: 'speed', pace: 'normal', speed: 300 }, 8)).toBe(240);
    expect(travelMiles({ kind: 'speed', pace: 'fast', speed: 300 }, 8)).toBe(320);
    expect(travelMiles({ kind: 'speed', pace: 'slow', speed: 300 }, 8)).toBe(160);
    expect(travelMiles({ kind: 'vessel', itemId: 'rowboat', name: 'Rowboat', mph: 1.5 }, 24)).toBe(36);
  });

  it('asks a CON save for each hour past 8, with DC 10 plus the extra hours', () => {
    expect(extendedTravelDcs(0, 8)).toEqual([]);
    expect(extendedTravelDcs(8, 9)).toEqual([11]);
    expect(extendedTravelDcs(6, 11)).toEqual([11, 12, 13]);
    // Em grande altitude cada hora conta 2: de 8 para 10 são duas salvaguardas.
    expect(extendedTravelDcs(8, 8 + exertionPerHour(true))).toEqual([11, 12]);
  });

  it('gives the pace effect on Perception, Survival and Stealth checks', () => {
    expect(travelPaceCheck('fast', 'stealth')).toEqual({ advantage: false, disadvantage: true });
    expect(travelPaceCheck('fast', 'survival')).toEqual({ advantage: false, disadvantage: true });
    expect(travelPaceCheck('normal', 'stealth')).toEqual({ advantage: false, disadvantage: true });
    expect(travelPaceCheck('normal', 'perception')).toEqual({ advantage: false, disadvantage: false });
    expect(travelPaceCheck('slow', 'perception')).toEqual({ advantage: true, disadvantage: false });
    expect(travelPaceCheck('slow', 'athletics')).toEqual({ advantage: false, disadvantage: false });
    expect(TRAVEL_CHECK.search.skill).toBe('perception');
  });
});
