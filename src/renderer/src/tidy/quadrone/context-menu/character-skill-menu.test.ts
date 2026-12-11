import { describe, expect, it, vi } from 'vitest';
import { characterSkillMenu } from './character-skill-menu';

describe('Quadrone character skill roll menu', () => {
  function fixture(canRoll = true, modes = true) {
    const roll = vi.fn(), rollWithMode = vi.fn(), inspect = vi.fn(), toggleFavorite = vi.fn();
    const menu = characterSkillMenu({ skill: 'perception', label: 'Percepção', canRoll, roll,
      rollWithMode: modes ? rollWithMode : undefined, inspect, isFavorite: false, toggleFavorite });
    return { menu, roll, rollWithMode, inspect, toggleFavorite };
  }
  it('routes declared modes through the existing host roller with the exact skill identity', () => {
    const f = fixture();
    f.menu.find(row => row.id === 'roll-normal')?.onSelect?.();
    f.menu.find(row => row.id === 'roll-adv')?.onSelect?.();
    f.menu.find(row => row.id === 'roll-dis')?.onSelect?.();
    expect(f.roll).toHaveBeenCalledWith('perception');
    expect(f.rollWithMode.mock.calls).toEqual([
      [{ kind: 'skill', skill: 'perception' }, 'advantage'],
      [{ kind: 'skill', skill: 'perception' }, 'disadvantage'],
    ]);
  });
  it('never fabricates modes for old hosts or permits a non-owner roll', () => {
    const old = fixture(true, false), limited = fixture(false);
    expect(old.menu.map(row => row.id)).toEqual(['roll-normal', 'inspect', 'favorite']);
    expect(limited.menu.map(row => row.id)).toEqual(['roll-normal', 'inspect', 'favorite']);
    expect(limited.menu[0]?.disabled).toBe(true);
    limited.menu[0]?.onSelect?.();
    expect(limited.roll).not.toHaveBeenCalled();
    limited.menu.find(row => row.id === 'inspect')?.onSelect?.();
    limited.menu.find(row => row.id === 'favorite')?.onSelect?.();
    expect(limited.inspect).toHaveBeenCalledOnce();
    expect(limited.toggleFavorite).toHaveBeenCalledOnce();
  });
});
