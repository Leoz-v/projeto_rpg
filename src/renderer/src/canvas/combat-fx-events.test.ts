import { describe, expect, it } from 'vitest';
import type { ChatEntry } from '../../../shared/protocol';
import { makeToken } from '../../../shared/protocol/test-fixtures';
import { deriveCombatFx, visibleFx } from './combat-fx-events';

type Attack = Extract<ChatEntry, { kind: 'attack_roll' }>;
type Cast = Extract<ChatEntry, { kind: 'spell_cast' }>;
type SpellDamage = Extract<ChatEntry, { kind: 'spell_damage' }>;

const hero = makeToken({ id: 'hero', mapId: 'map', characterId: 'char' });
const orc = makeToken({ id: 'orc', mapId: 'map', position: { x: 500, y: 0 } });
const wolf = makeToken({ id: 'wolf', mapId: 'map', position: { x: 500, y: 300 } });
const group = (type: 'slashing' | 'piercing' | 'fire' | 'force') => ({ dice: '1d8', type, rolls: [], total: 5 });

const attack = (overrides: Partial<Attack> = {}): Attack => ({
  kind: 'attack_roll', id: 'hit', at: 1, authorId: 'p', attackerName: 'Hero', attackerTokenId: 'hero', range: 'melee', label: 'Longsword',
  targetTokenId: 'orc', targetName: 'Orc', visibility: 'public', mode: 'normal', dice: [15], natural: 15, modifier: 5, total: 20,
  critical: false, fumble: false, advantage: [], disadvantage: [], notes: [], reminders: [], hit: true,
  damage: { groups: [group('slashing')], bonus: 0, total: 5, defenses: [], proposalId: 'proposal' }, ...overrides,
});
const cast = (part: object): Cast => ({
  kind: 'spell_cast', id: 'cast', at: 1, authorId: 'p', characterId: 'char', characterName: 'Hero', spellName: 'Any', level: 1,
  effect: { spellId: 'any', parts: [part] },
} as unknown as Cast);
const spellDamage = (targets: string[]): SpellDamage => ({
  kind: 'spell_damage', id: 'damage', at: 2, authorId: 'p', spellOf: { entryId: 'cast', part: 0 }, casterName: 'Hero', label: 'Any', visibility: 'public',
  results: targets.map((targetTokenId) => ({ targetTokenId, targetName: targetTokenId, groups: [group('force')], total: 4, defenses: [] })),
});

function derive(fresh: ChatEntry[], options: { role?: 'gm' | 'player'; past?: ChatEntry[]; tokens?: Record<string, typeof hero>; rev?: number } = {}) {
  const past = options.past ?? [];
  const before = {
    rev: 4, chatFrom: 0, info: { role: options.role ?? 'player' as const, playerId: 'p' },
    state: { campaign: { id: 'c', name: 'C' }, activeMapId: 'map', tokens: options.tokens ?? { hero, orc, wolf }, chat: past },
  };
  return deriveCombatFx(before, { ...before, rev: options.rev ?? 5, state: { ...before.state, chat: [...past, ...fresh] } });
}

describe('combat effects from live entries', () => {
  it('draws weapons by reach and damage type', () => {
    expect(derive([attack()])).toMatchObject([{ entryId: 'hit', sourceTokenId: 'hero', targetTokenId: 'orc', style: 'slash', hit: true }]);
    const styleOf = (range: 'melee' | 'ranged', type: 'piercing' | 'fire') =>
      derive([attack({ range, damage: { groups: [group(type)], bonus: 0, total: 5, defenses: [], proposalId: 'x' } })])[0]?.style;
    expect(styleOf('melee', 'piercing')).toBe('pierce');
    expect(styleOf('ranged', 'piercing')).toBe('arrow');
    expect(styleOf('ranged', 'fire')).toBe('bolt');
  });

  it('keeps the color of the spell on a miss, which records no damage', () => {
    const past = [cast({ kind: 'attack', attackKind: 'ranged', count: 1, damage: [{ dice: '1d10', type: 'fire' }], onHitConditions: [] })];
    const hit = derive([attack({ range: 'ranged', spellOf: { entryId: 'cast', part: 0 }, damage: { groups: [group('fire')], bonus: 0, total: 5, defenses: [], proposalId: 'x' } })], { past });
    const miss = attack({ range: 'ranged', spellOf: { entryId: 'cast', part: 0 }, hit: false });
    delete miss.damage;
    expect(derive([miss], { past })).toMatchObject([{ style: 'bolt', hit: false, color: hit[0]?.color }]);
  });

  it('sends one dart per projectile, from the caster to each chosen target', () => {
    const past = [cast({ kind: 'damage', count: 3, damage: [{ dice: '1d4+1', type: 'force' }] })];
    const events = derive([spellDamage(['orc', 'orc', 'wolf'])], { past });
    expect(events.map((e) => [e.style, e.sourceTokenId, e.targetTokenId, e.index, e.count])).toEqual([
      ['dart', 'hero', 'orc', 0, 3], ['dart', 'hero', 'orc', 1, 3], ['dart', 'hero', 'wolf', 2, 3],
    ]);
  });

  it('shows damage without projectiles only on the target', () => {
    const past = [cast({ kind: 'damage', count: 1, damage: [{ dice: '2d8', type: 'force' }] })];
    const [event] = derive([spellDamage(['orc'])], { past });
    expect(event?.style).toBe('burst');
    expect(event).not.toHaveProperty('sourceTokenId');
  });

  it('never reveals an origin or a target the viewer does not see', () => {
    const views: Record<string, typeof hero>[] = [
      { orc }, { orc, hero: { ...hero, detectionLevel: 'imprecise' } }, { orc, hero: { ...hero, hidden: true } }, { orc, hero: { ...hero, mapId: 'other' } },
    ];
    for (const tokens of views) {
      expect(derive([attack()], { tokens })[0]).not.toHaveProperty('sourceTokenId');
    }
    expect(derive([attack({ attackerName: 'Desconhecido' })])[0]).not.toHaveProperty('sourceTokenId');
    expect(derive([attack()], { tokens: { hero } })).toEqual([]);
    expect(derive([attack()], { tokens: { hero, orc: { ...orc, hidden: true } } })).toEqual([]);
    expect(derive([attack()], { role: 'gm', tokens: { hero, orc: { ...orc, hidden: true } } })).toHaveLength(1);
    expect(derive([{ kind: 'hidden_roll', id: 'secret', at: 1, authorId: 'gm' }])).toEqual([]);
  });

  it('follows the vision of the token the GM selected', () => {
    const events = derive([attack()], { role: 'gm' });
    const seenBy = (...ids: string[]) => visibleFx(events, (id) => ids.includes(id));
    expect(seenBy('hero', 'orc')).toEqual(events);
    expect(seenBy('orc')).toHaveLength(1);
    expect(seenBy('orc')[0]).not.toHaveProperty('sourceTokenId');
    expect(seenBy('hero')).toEqual([]);
  });

  it('does not replay history, gaps or already known entries', () => {
    expect(derive([], { past: [attack()] })).toEqual([]);
    expect(derive([attack()], { rev: 6 })).toEqual([]);
  });
});
