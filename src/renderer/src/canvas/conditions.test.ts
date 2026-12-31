import { describe, expect, it } from 'vitest';
import type { SessionCharacter, Token } from '../../../shared/protocol';
import { makeToken } from '../../../shared/protocol/test-fixtures';
import { conditionLabels, tokenConditions, tokenMarks } from './conditions';
import { fitMarks, tokenTitle } from './token-marks';

const token = (overrides: Partial<Token>): Token => makeToken({ id: 't', mapId: 'm', name: 'Goblin', size: 'small', monsterId: 'goblin', conditions: { active: [{ condition: 'prone' }], exhaustion: 0 }, ...overrides });

describe('token conditions', () => {
  it('uses the character conditions for a character token, and its own otherwise', () => {
    const hero = { conditions: { active: [{ condition: 'poisoned' }], exhaustion: 2 } } as SessionCharacter;
    expect(tokenConditions(token({}), {}).active).toEqual([{ condition: 'prone' }]);
    expect(tokenConditions(token({ characterId: 'h' }), { h: hero })).toEqual(hero.conditions);
    expect(tokenConditions(token({ characterId: 'gone' }), {})).toEqual({ active: [], exhaustion: 0 });
  });

  it('labels the conditions in pt-BR, exhaustion last with its level', () => {
    expect(conditionLabels({ active: [{ condition: 'prone' }, { condition: 'poisoned' }], exhaustion: 3 })).toEqual(['Caído', 'Envenenado', 'Exaustão 3']);
    expect(conditionLabels({ active: [], exhaustion: 0 })).toEqual([]);
  });
});

describe('token marks', () => {
  const afflicted = token({
    conditions: { active: [{ condition: 'prone' }, { condition: 'poisoned' }], exhaustion: 2 },
    spellEffects: [{ id: 'a', name: 'Bless' }, { id: 'b', name: 'Haste' }] as Token['spellEffects'],
  });

  it('gives each condition an icon and gathers the other effects in one', () => {
    expect(tokenMarks(afflicted, { characters: {}, combat: null, tokens: {} })).toEqual([
      { icon: 'prone', labels: ['Caído'] },
      { icon: 'poisoned', labels: ['Envenenado'] },
      { icon: 'exhaustion', labels: ['Exaustão 2'], badge: '2' },
      { icon: 'effects', labels: ['Bless', 'Haste'], badge: '2' },
    ]);
  });

  it('sums up what does not fit, and keeps every name in the tooltip', () => {
    const marks = tokenMarks(afflicted, { characters: {}, combat: null, tokens: {} });
    expect(fitMarks(marks, 4)).toBe(marks);
    const row = fitMarks(marks, 3);
    expect(row).toHaveLength(3);
    expect(row[2]).toEqual({ icon: 'more', labels: ['Exaustão 2', 'Bless', 'Haste'], badge: '+2' });
    expect(tokenTitle('Goblin', marks)).toBe('Goblin\nCaído, Envenenado, Exaustão 2, Bless, Haste');
    expect(tokenTitle('Goblin', [])).toBe('Goblin');
  });
});
