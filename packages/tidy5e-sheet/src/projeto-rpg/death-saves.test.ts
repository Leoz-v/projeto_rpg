import { describe, expect, it } from 'vitest';
import { characterInCombat, deathSaveTrayState, deathTrayPreference } from './features/death-saves';
import type { TableView } from './host-api';

const normal = { successes: 0, failures: 0, stable: false, dead: false };

describe('portrait death-save tray', () => {
  it('only offers a manual death save to an editor of a dying character outside combat', () => {
    const hp = { value: 0, max: 18 };
    expect(deathSaveTrayState(hp, normal, false, true)).toMatchObject({ canRoll: true, dying: true });
    expect(deathSaveTrayState(hp, normal, false, false)).toMatchObject({ canRoll: false, label: 'Morrendo' });
    expect(deathSaveTrayState(hp, normal, true, true)).toMatchObject({ canRoll: false, label: 'Automática' });
    expect(deathSaveTrayState(hp, { ...normal, stable: true }, false, true)).toMatchObject({ canRoll: false, label: 'Estável' });
    expect(deathSaveTrayState(hp, { ...normal, dead: true, failures: 0 }, false, true)).toMatchObject({ canRoll: false, label: 'Morto' });
    expect(deathSaveTrayState({ value: 5, max: 18 }, normal, false, true)).toMatchObject({ canRoll: false, label: 'Sem teste' });
    expect(deathSaveTrayState({ value: 0, max: 0 }, normal, false, true).canRoll).toBe(false);
  });

  it('only treats a character as in combat if its own token is on the tracker', () => {
    const state = { combat: { combatants: [{ tokenId: 't' }, { tokenId: 'missing' }] }, tokens: { t: { characterId: 'down' } } } as unknown as TableView['state'];
    expect(characterInCombat(state, 'down')).toBe(true);
    expect(characterInCombat(state, 'other')).toBe(false);
    expect(characterInCombat({ ...state, combat: null }, 'down')).toBe(false);
  });

  it('auto-opens when downed but honors closing it; resets on recovery or actor switch', () => {
    const alive = deathTrayPreference(null, 'pc', false);
    expect(alive.visible).toBe(false);
    const down = deathTrayPreference(alive, 'pc', true);
    expect(down.visible).toBe(true);
    const closed = { ...down, visible: false };
    expect(deathTrayPreference(closed, 'pc', true)).toBe(closed);
    const recovered = deathTrayPreference(closed, 'pc', false);
    expect(recovered.visible).toBe(false);
    expect(deathTrayPreference(recovered, 'pc', true).visible).toBe(true);
    expect(deathTrayPreference(closed, 'another', true).visible).toBe(true);
  });
});
