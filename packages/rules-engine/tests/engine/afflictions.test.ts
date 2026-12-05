import { describe, expect, it } from 'vitest';
import { afflictionRestRules, catchesAffliction, clampExhaustionCauses, exhaustionAfterLongRest, fightAffliction, halvedHitDieHealing, healingBlocked, laughterOver, loadSrdCompendium, lockedExhaustion, symptomatic } from '../../src';

/** Maldições e contágios (nota 0133). */

describe('curses and magical contagions (note 0133)', () => {
  const { afflictions, spells, items } = loadSrdCompendium();
  const of = (id: string) => {
    const a = afflictions.find((x) => x.id === id);
    if (!a) throw new Error(id);
    return a;
  };

  it('imports Demonic Possession and the three example contagions', () => {
    expect(afflictions.filter((a) => !a.source).map((a) => a.id)).toEqual(['demonic_possession', 'cackle_fever', 'sewer_plague', 'sight_rot']);
    expect(of('cackle_fever')).toMatchObject({ incubation: '1d4', immuneSpecies: ['gnome'], symptoms: { exhaustion: 'locked' }, spread: { kind: 'emanation', radius: 10, dc: 10 } });
    expect(of('sewer_plague').fight).toMatchObject({ at: 'dawn', dc: 11, exhaustionSteps: true });
    expect(of('sight_rot').symptoms.conditions).toEqual(['blinded']);
    expect(of('demonic_possession').possession).toEqual({ ability: 'cha', dc: 15 });
  });

  it('points to spells and tools that exist', () => {
    for (const a of afflictions) for (const id of a.endedBy) expect(spells.some((s) => s.id === id), id).toBe(true);
    expect(items.some((i) => i.id === of('sight_rot').ointment?.tool)).toBe(true);
  });

  it('gnomes, the immune, the infected and those who resisted that source do not catch it', () => {
    const cackle = of('cackle_fever');
    expect(catchesAffliction(cackle, { speciesId: 'gnome' })).toBe('species');
    expect(catchesAffliction(cackle, { speciesId: 'human' })).toBe('yes');
    expect(catchesAffliction(cackle, { afflictions: [{ id: 'cackle_fever' }] })).toBe('has');
    expect(catchesAffliction(cackle, { guard: [{ id: 'cackle_fever' }] })).toBe('immune');
    expect(catchesAffliction(cackle, { guard: [{ id: 'cackle_fever', from: 'a' }] }, 'a')).toBe('resisted');
    expect(catchesAffliction(cackle, { guard: [{ id: 'cackle_fever', from: 'a' }] }, 'b')).toBe('yes');
  });

  it('Cackle Fever ends after three successes and leaves the creature immune', () => {
    const fight = of('cackle_fever').fight;
    if (!fight) throw new Error('fight');
    expect(fightAffliction(fight, {}, true, 1)).toEqual({ ends: false, successes: 1, exhaustion: 0, immune: false });
    expect(fightAffliction(fight, { successes: 1 }, false, 1)).toEqual({ ends: false, successes: 1, exhaustion: 0, immune: false });
    expect(fightAffliction(fight, { successes: 2 }, true, 1)).toEqual({ ends: true, exhaustion: 0, immune: true });
  });

  it('Sewer Plague trades Exhaustion levels at dawn and ends at 0', () => {
    const fight = of('sewer_plague').fight;
    if (!fight) throw new Error('fight');
    expect(fightAffliction(fight, {}, false, 1)).toEqual({ ends: false, exhaustion: 1, immune: false });
    expect(fightAffliction(fight, {}, true, 2)).toEqual({ ends: false, exhaustion: -1, immune: false });
    expect(fightAffliction(fight, {}, true, 1)).toEqual({ ends: true, exhaustion: -1, immune: false });
  });

  it('Demonic Possession ends on one success after a Long Rest', () => {
    const fight = of('demonic_possession').fight;
    if (!fight) throw new Error('fight');
    expect(fightAffliction(fight, {}, true, 0).ends).toBe(true);
    expect(fightAffliction(fight, {}, false, 0).ends).toBe(false);
  });

  it('Sewer Plague halves Hit Dice and blocks Long Rest recovery only with symptoms and Exhaustion', () => {
    const sewer = { affliction: of('sewer_plague'), state: {} };
    expect(afflictionRestRules([sewer], 1)).toEqual({ halfHitDice: true, noLongRestRecovery: true, noBenefit: {} });
    expect(afflictionRestRules([sewer], 0)).toEqual({ halfHitDice: false, noLongRestRecovery: false, noBenefit: {} });
    expect(afflictionRestRules([{ ...sewer, state: { incubating: 2 } }], 1)).toEqual({ halfHitDice: false, noLongRestRecovery: false, noBenefit: {} });
    expect(halvedHitDieHealing(7)).toBe(3);
    expect(symptomatic({ incubating: 1 })).toBe(false);
  });

  it('the Cackle Fever Exhaustion is locked to the contagion', () => {
    expect(exhaustionAfterLongRest(2, lockedExhaustion({ contagion: 1 }))).toBe(1);
    expect(exhaustionAfterLongRest(1, lockedExhaustion({ contagion: 1 }))).toBe(1);
    expect(clampExhaustionCauses({ suffocation: 1, contagion: 1 }, 1)).toEqual({ suffocation: 1 });
  });

  it('the laughter ends by itself after 1 minute', () => {
    expect(laughterOver(3, 12, 10)).toBe(false);
    expect(laughterOver(3, 13, 10)).toBe(true);
    expect(laughterOver(undefined, 13, 10)).toBe(false);
  });
});

describe('monster curses (note 0137)', () => {
  const { afflictions } = loadSrdCompendium();
  const of = (id: string) => {
    const a = afflictions.find((x) => x.id === id);
    if (!a) throw new Error(id);
    return a;
  };

  it('imports the five monster curses with their source action', () => {
    expect(afflictions.filter((a) => a.source).map((a) => [a.id, a.source?.monsters, a.source?.actionId])).toEqual([
      ['mummy_rot', ['mummy'], 'rotting_fist'],
      ['mummy_lord_rot', ['mummy_lord'], 'rotting_fist'],
      ['rakshasa_curse', ['rakshasa'], 'cursed_touch'],
      ['incubus_curse', ['incubus'], 'restless_touch'],
      ['aboleth_mucus', ['aboleth'], 'mucus_cloud'],
    ]);
  });

  it('blocks healing and the benefits of rests', () => {
    expect(healingBlocked([{ affliction: of('mummy_rot'), state: {} }], true)).toBe('Mummy Rot');
    expect(healingBlocked([{ affliction: of('aboleth_mucus'), state: {} }], false)).toBe('Mucus Cloud');
    expect(healingBlocked([{ affliction: of('aboleth_mucus'), state: {} }], true)).toBeUndefined();
    expect(afflictionRestRules([{ affliction: of('rakshasa_curse'), state: {} }], 0).noBenefit).toEqual({ short: 'Rakshasa Curse', long: 'Rakshasa Curse' });
    expect(afflictionRestRules([{ affliction: of('incubus_curse'), state: {} }], 0).noBenefit).toEqual({ short: 'Restless Touch' });
  });
});
