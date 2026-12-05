import { describe, expect, it } from 'vitest';
import { costInCp, inventoryEntryProblems, loadSrdCompendium, payCoins, purseInCp, serviceOf, servicePrice } from '../../src';

const purse = (coins: Partial<Record<'cp' | 'sp' | 'ep' | 'gp' | 'pp', number>>) => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...coins });

describe('coins (note 0130)', () => {
  it('values coins in copper pieces', () => {
    expect(costInCp({ amount: 2, coin: 'sp' })).toBe(20);
    expect(costInCp({ amount: 1, coin: 'pp' })).toBe(1000);
    expect(purseInCp(purse({ gp: 1, ep: 1, sp: 1, cp: 1 }))).toBe(161);
  });

  it('pays with the smaller coins first and keeps the larger ones', () => {
    expect(payCoins(purse({ gp: 10, sp: 5 }), 20)).toEqual(purse({ gp: 10, sp: 3 }));
    expect(payCoins(purse({ gp: 3, sp: 2, cp: 7 }), 7)).toEqual(purse({ gp: 3, sp: 2 }));
  });

  it('gives change in gold, silver and copper', () => {
    expect(payCoins(purse({ gp: 1 }), 4)).toEqual(purse({ sp: 9, cp: 6 }));
    expect(payCoins(purse({ pp: 1, cp: 5 }), 100)).toEqual(purse({ gp: 9, cp: 5 }));
    expect(payCoins(purse({ ep: 3 }), 60)).toEqual(purse({ ep: 1, gp: 0, sp: 4 }));
  });

  it('refuses what the purse cannot pay', () => {
    expect(payCoins(purse({ sp: 9 }), 100)).toBeNull();
    expect(payCoins(purse({}), 0)).toEqual(purse({}));
  });
});

describe('mounts, vehicles and services (SRD pp. 100-102)', () => {
  const compendium = loadSrdCompendium();
  const item = (id: string) => compendium.items.find((i) => i.id === id);

  it('links each mount to its stat block', () => {
    const mounts = compendium.items.filter((i) => i.kind === 'gear' && i.mount);
    expect(mounts.map((m) => m.id).sort()).toEqual(['camel', 'draft_horse', 'elephant', 'mastiff', 'mule', 'pony', 'riding_horse', 'warhorse']);
    for (const m of mounts) {
      if (m.kind !== 'gear' || !m.mount) continue;
      const monsterId = m.mount.monsterId;
      expect(compendium.creatures.some((c) => c.id === monsterId)).toBe(true);
    }
    expect(item('warhorse')).toMatchObject({ cost: { amount: 400, coin: 'gp' }, mount: { carryingCapacity: 540 } });
  });

  it('reads the ship table', () => {
    expect(item('galley')).toMatchObject({ vehicle: { speedMph: 4, crew: 80, passengers: 0, cargoTons: 150, ac: 15, hp: 500, damageThreshold: 20 } });
    expect(item('keelboat')).toMatchObject({ vehicle: { cargoTons: 0.5 } });
    expect(item('rowboat')).toMatchObject({ weight: 100, vehicle: { speedMph: 1.5, ac: 11, hp: 50 } });
  });

  it('prices barding at four times the armor and twice the weight', () => {
    expect(item('barding_plate_armor')).toMatchObject({ weight: 130, cost: { amount: 6000, coin: 'gp' } });
    expect(item('barding_shield')).toBeUndefined();
  });

  it('keeps services out of the inventory and prices them by the day, mile or use', () => {
    expect(serviceOf(item('lifestyle_modest'))).toEqual({ per: 'day', cost: { amount: 1, coin: 'gp' } });
    expect(serviceOf(item('messenger'))).toEqual({ per: 'mile', cost: { amount: 2, coin: 'cp' } });
    expect(serviceOf(item('meal_modest'))).toEqual({ per: undefined, cost: { amount: 1, coin: 'sp' } });
    expect(serviceOf(item('rope'))).toBeUndefined();
    expect(servicePrice({ amount: 2, coin: 'sp' }, 7)).toEqual({ amount: 14, coin: 'sp' });
    expect(inventoryEntryProblems({ itemId: 'inn_stay_modest' }, compendium)).toEqual(['Inn Stay (Modest) é um serviço: pague em vez de guardar.']);
    expect(inventoryEntryProblems({ itemId: 'ale_mug' }, compendium)).toEqual([]);
  });
});
