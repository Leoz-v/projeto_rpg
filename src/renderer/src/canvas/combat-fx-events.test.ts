import type { MapEffect } from '../../../shared/map-effect';
import type { SpellAnimation } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import type { AreaTemplate, ChatEntry } from '../../../shared/protocol';
import { makeToken } from '../../../shared/protocol/test-fixtures';
import { deriveCombatFx, numbersOnly, visibleFx } from './combat-fx-events';

type Attack = Extract<ChatEntry, { kind: 'attack_roll' }>;
type Cast = Extract<ChatEntry, { kind: 'spell_cast' }>;
type Save = Extract<ChatEntry, { kind: 'save_roll' }>;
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
const cast = (part: object, animation?: SpellAnimation): Cast => ({
  kind: 'spell_cast', id: 'cast', at: 1, authorId: 'p', characterId: 'char', characterName: 'Hero', spellName: 'Any', level: 1,
  effect: { spellId: 'any', parts: [part], ...(animation ? { animation } : {}) },
} as unknown as Cast);
const spellDamage = (targets: string[]): SpellDamage => ({
  kind: 'spell_damage', id: 'damage', at: 2, authorId: 'p', spellOf: { entryId: 'cast', part: 0 }, casterName: 'Hero', label: 'Any', visibility: 'public',
  results: targets.map((targetTokenId) => ({ targetTokenId, targetName: targetTokenId, groups: [group('force')], total: 4, defenses: [] })),
});

const byId = (list: AreaTemplate[] = []): Record<string, AreaTemplate> => Object.fromEntries(list.map((t) => [t.id, t]));

function derive(fresh: ChatEntry[], options: { role?: 'gm' | 'player'; past?: ChatEntry[]; tokens?: Record<string, typeof hero>; rev?: number; templates?: AreaTemplate[]; left?: AreaTemplate[]; hp?: number; healed?: { damage: number; temp: number }; then?: Record<string, typeof hero>; design?: MapEffect } = {}) {
  const past = options.past ?? [];
  const before = {
    rev: 4, chatFrom: 0, info: { role: options.role ?? 'player' as const, playerId: 'p' },
    state: { campaign: { id: 'c', name: 'C' }, activeMapId: 'map', tokens: options.tokens ?? { hero, orc, wolf }, chat: past,
      templates: byId(options.templates), characters: { char: { hp: { damage: options.hp ?? 0, temp: 0 } } },
      ...(options.design ? { mapEffects: { effects: { own: { id: 'own', revision: 1, name: 'Own', scene: 'token' as const, effect: options.design } }, uses: [], sounds: {} } } : {}) },
  };
  return deriveCombatFx(before, { ...before, rev: options.rev ?? 5, state: { ...before.state, templates: byId(options.left), tokens: options.then ?? before.state.tokens,
    characters: options.healed ? { char: { hp: options.healed } } : before.state.characters, chat: [...past, ...fresh] } });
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
    expect(events.map((e) => [e.style, e.sourceTokenId, 'targetTokenId' in e && e.targetTokenId, e.index, e.count])).toEqual([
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

describe('area effects', () => {
  const casts = [cast({ kind: 'save', ability: 'dex', onSuccess: 'half', damage: [{ dice: '8d6', type: 'fire' }] })];
  const template = (overrides: Partial<AreaTemplate> = {}): AreaTemplate => ({
    id: 'template', mapId: 'map', authorId: 'p', label: 'Any', area: { shape: 'sphere', radius: 20 }, at: { x: 6, y: 1 }, fromTokenId: 'hero',
    source: { entryId: 'cast', part: 0 }, targets: ['orc', 'wolf'], lasting: false, ...overrides,
  });
  const save = (overrides: Partial<Save> = {}): Save => ({
    kind: 'save_roll', id: 'save', at: 3, authorId: 'p', actorName: 'Hero', label: 'Any', ability: 'dex', dc: 15, onSuccess: 'half', visibility: 'public',
    damage: { groups: [group('fire')], total: 28 }, conditions: [], spellOf: { entryId: 'cast', part: 0 },
    results: ['orc', 'wolf'].map((targetTokenId, i) => ({ targetTokenId, targetName: targetTokenId, success: i === 1 })), ...overrides,
  } as Save);

  it('throws a sphere from the caster to the center of its template, once for all targets', () => {
    expect(derive([save()], { past: casts, templates: [template()] })).toMatchObject([{
      style: 'area', element: 'fire', arrival: 'shot', sourceTokenId: 'hero', witnessIds: ['orc', 'wolf'], shape: { shape: 'circle', center: { x: 6, y: 1 }, radius: 20 },
    }]);
  });

  it('renders each positioned area of one spell resolution exactly once', () => {
    const areas = [
      template({ id: 'first', areaIndex: 0, at: { x: 6, y: 1 } }),
      template({ id: 'second', areaIndex: 1, at: { x: 9, y: 2 } }),
    ];
    expect(derive([save()], { past: casts, templates: areas })).toMatchObject([
      { style: 'area', shape: { center: { x: 6, y: 1 } } },
      { style: 'area', shape: { center: { x: 9, y: 2 } } },
    ]);
  });

  it('counts as witnesses only the targets the viewer sees', () => {
    const tokens = { hero, orc, wolf: { ...wolf, detectionLevel: 'imprecise' as const } };
    expect(derive([save()], { past: casts, tokens, templates: [template()] })).toMatchObject([{ witnessIds: ['orc'] }]);
  });

  it('follows the shape: cones leave the caster and cylinders fall', () => {
    const one = (area: AreaTemplate['area']) => derive([save()], { past: casts, templates: [template({ area })] })[0];
    expect(one({ shape: 'cone', length: 15 })).toMatchObject({ arrival: 'none', shape: { shape: 'cone', length: 15 } });
    expect(one({ shape: 'cylinder', radius: 10, height: 40 })).toMatchObject({ arrival: 'fall', shape: { shape: 'circle', radius: 10 } });
  });

  it('shows only the explosion to who does not see the caster, and no shape that would point back', () => {
    const tokens = { orc, wolf };
    const ball = derive([save({ actorName: 'Desconhecido' })], { past: casts, tokens, templates: [template()] });
    expect(ball).toMatchObject([{ style: 'area', arrival: 'none' }]);
    expect(ball[0]).not.toHaveProperty('sourceTokenId');
    expect(derive([save()], { past: casts, tokens, templates: [template({ area: { shape: 'cone', length: 15 } })] }).map((e) => e.style)).toEqual(['burst', 'burst']);
  });

  it('marks each target when no area was placed, except who avoided it all', () => {
    expect(derive([save()], { past: casts }).map((e) => e.style)).toEqual(['burst', 'burst']);
    expect(derive([save({ onSuccess: 'none' })], { past: casts })).toMatchObject([{ style: 'burst', targetTokenId: 'orc' }]);
  });

  it('breaks out once when the area stays, then touches only who saves in it', () => {
    const lasting = template({ lasting: true });
    expect(derive([save()], { past: casts, templates: [lasting], left: [lasting] }).map((e) => e.style)).toEqual(['area']);
    expect(derive([save({ id: 'later' })], { past: [...casts, save()], templates: [lasting], left: [lasting] }).map((e) => e.style)).toEqual(['burst', 'burst']);
  });

  it('finds the area of a monster action by the template that left with it', () => {
    const breath = template({ source: { tokenId: 'hero', actionId: 'fire_breath' }, area: { shape: 'cone', length: 30 } });
    const entry = save();
    delete entry.spellOf;
    expect(derive([entry], { templates: [breath] })).toMatchObject([{ style: 'area', shape: { shape: 'cone' } }]);
    // Still on the map: it belongs to something else.
    expect(derive([entry], { templates: [breath], left: [breath] }).map((e) => e.style)).toEqual(['burst', 'burst']);
  });
});

describe('hit points on the token', () => {
  const applied = (overrides: Partial<Extract<ChatEntry, { kind: 'damage_applied' }>> = {}): ChatEntry =>
    ({ kind: 'damage_applied', id: 'applied', at: 4, authorId: 'gm', targetTokenId: 'orc', targetName: 'Orc', amount: 9, notes: [], ...overrides });
  const heal = (targetTokenId: string, temporary = false): ChatEntry => ({
    kind: 'spell_applied', id: 'heal', at: 4, authorId: 'p', spellOf: { entryId: 'cast', part: 0 }, casterName: 'Hero', label: 'Any',
    healing: { rolls: [], total: 8, full: false, temporary }, results: [{ targetTokenId, targetName: targetTokenId, notes: [] }],
  });

  it('shows the damage the GM applied, in the color of its main type', () => {
    const past = [attack({ damage: { groups: [group('slashing'), { ...group('fire'), total: 9 }], bonus: 0, total: 14, defenses: [], proposalId: 'x' } })];
    const [burning] = derive([applied({ revealWith: 'hit' })], { past });
    expect(burning).toMatchObject({ style: 'hp', change: 'damage', amount: 9, targetTokenId: 'orc', element: 'fire' });
    // Without the source, which the Host may withhold, the type stays unknown.
    expect(derive([applied()], { past })[0]).toMatchObject({ amount: 9, element: 'steel' });
  });

  it('says nothing about a token the viewer does not see', () => {
    expect(derive([applied()], { tokens: { hero } })).toEqual([]);
    expect(derive([applied()], { tokens: { orc: { ...orc, detectionLevel: 'imprecise' } } })).toEqual([]);
  });

  it('counts what was recovered, not what was rolled', () => {
    expect(derive([heal('hero')], { hp: 3, healed: { damage: 0, temp: 0 } })).toMatchObject([{ change: 'healing', amount: 3, targetTokenId: 'hero' }]);
    expect(derive([heal('hero', true)], { healed: { damage: 0, temp: 8 } })).toMatchObject([{ change: 'temporary', amount: 8 }]);
  });

  it('lights up without a number when the hit points are hidden or already full', () => {
    for (const target of ['orc', 'hero']) {
      const events = derive([heal(target)]);
      expect(events).toMatchObject([{ change: 'healing', targetTokenId: target }]);
      expect(events[0]).not.toHaveProperty('amount');
    }
  });

  it('leaves only words and numbers for who wants no animation', () => {
    const miss = attack({ id: 'miss', hit: false });
    const events = derive([attack(), miss, attack({ id: 'crit', critical: true }), applied(), heal('hero')]);
    expect(numbersOnly(events).map((e) => [e.entryId, e.style])).toEqual([['miss', 'words'], ['crit', 'words'], ['applied', 'hp']]);
    expect(numbersOnly(events).at(-1)).toMatchObject({ plain: true });
  });

  it('reads the hit points of a monster for who sees them', () => {
    const hurt = { ...orc, hp: { max: 20, damage: 12, temp: 0 } };
    expect(derive([heal('orc')], { tokens: { hero, orc: hurt }, then: { hero, orc: { ...hurt, hp: { max: 20, damage: 4, temp: 0 } } } }))
      .toMatchObject([{ change: 'healing', amount: 8 }]);
  });
});

describe('the animation chosen for a spell (note 0278)', () => {
  const bolt = (animation: SpellAnimation, overrides: Partial<Attack> = {}) =>
    derive([attack({ range: 'ranged', spellOf: { entryId: 'cast', part: 0 }, damage: { groups: [group('fire')], bonus: 0, total: 5, defenses: [], proposalId: 'x' }, ...overrides })],
      { past: [cast({ kind: 'attack', attackKind: 'ranged', count: 1, damage: [{ dice: '1d10', type: 'fire' }], onHitConditions: [] }, animation)] })[0];
  const blast = (animation: SpellAnimation, shape: AreaTemplate['area'] = { shape: 'sphere', radius: 20 }, placed = true) => derive([{
    kind: 'save_roll', id: 'save', at: 3, authorId: 'p', actorName: 'Hero', label: 'Any', ability: 'dex', dc: 15, onSuccess: 'half', visibility: 'public',
    damage: { groups: [group('fire')], total: 28 }, conditions: [], spellOf: { entryId: 'cast', part: 0 }, results: [{ targetTokenId: 'orc', targetName: 'orc', success: false }],
  } as unknown as ChatEntry], {
    past: [cast({ kind: 'save', damage: [{ dice: '8d6', type: 'fire' }] }, animation)],
    templates: placed ? [{ id: 't', mapId: 'map', authorId: 'p', label: 'Any', area: shape, at: { x: 6, y: 1 }, fromTokenId: 'hero', source: { entryId: 'cast', part: 0 }, targets: [], lasting: false }] : [],
  });

  it('changes the movement, the matter and the color on their own', () => {
    expect(bolt({ motion: 'arrow_shot' })).toMatchObject({ style: 'arrow', element: 'fire' });
    expect(bolt({ look: 'cold' })).toMatchObject({ style: 'bolt', element: 'frost' });
    expect(bolt({ color: '#00ff80' })).toMatchObject({ style: 'bolt', element: 'fire', color: 0x00ff80 });
    expect(bolt({ look: 'cold', color: '#00ff80' })).toMatchObject({ element: 'frost', color: 0x00ff80 });
  });

  it('keeps what the attack did when there is no animation', () => {
    expect(bolt({ motion: 'no_animation' }, { hit: false })).toMatchObject({ style: 'words', hit: false });
  });

  it('applies to areas and to saves without one', () => {
    expect(blast({ motion: 'impact_only' })).toMatchObject([{ style: 'area', arrival: 'none' }]);
    expect(blast({ motion: 'projectile' }, { shape: 'cylinder', radius: 10, height: 40 })).toMatchObject([{ style: 'area', arrival: 'shot' }]);
    expect(blast({ motion: 'missiles', look: 'radiant' }, undefined, false)).toMatchObject([{ style: 'dart', element: 'holy', sourceTokenId: 'hero' }]);
    expect(blast({ motion: 'no_animation' })).toEqual([]);
  });
});

describe('the campaign effect of a spell or weapon (note 0290)', () => {
  const design: MapEffect = {
    motion: 'missiles', matter: 'shadow', colors: { main: '#00ff80', core: '#ffffff', spark: '#ffffff', smoke: null },
    size: 1, speed: 1, glow: 1, particles: 1, smoke: 1, trail: 1, weight: 1, sounds: { leave: null, land: null },
  };
  const own = { style: 'dart', element: 'shadow', color: 0x00ff80, design };
  const spell = (effect: object): ChatEntry[] => [{ ...cast({ kind: 'damage', count: 1, damage: { dice: '1d4', type: 'fire' } }, { motion: 'blade' }), effect: { spellId: 'any', parts: [{ kind: 'damage', count: 1 }], ...effect } } as unknown as ChatEntry];

  it('replaces the look of a weapon, and wins over the animation of a spell', () => {
    expect(derive([attack({ mapEffect: 'own' })], { design })).toMatchObject([own]);
    expect(derive([spellDamage(['orc'])], { design, past: spell({ mapEffect: 'own', animation: { motion: 'blade' } }) })).toMatchObject([own]);
  });

  it('knows who cast an impact only when layers may be drawn on them', () => {
    const impact: MapEffect = { ...design, motion: 'impact_only' };
    const cast = (each: MapEffect) => derive([spellDamage(['orc'])], { design: each, past: spell({ mapEffect: 'own' }) })[0];
    expect(cast(impact)).toMatchObject({ style: 'burst' });
    expect(cast(impact)?.sourceTokenId).toBeUndefined();
    expect(cast({ ...impact, advanced: { main: true, layers: [] } })).toMatchObject({ style: 'burst', sourceTokenId: 'hero' });
  });

  it('leaves the automatic look when it no longer exists', () => {
    const [gone] = derive([attack({ mapEffect: 'removed' })], { design });
    expect(gone).toMatchObject({ style: 'slash', element: 'steel' });
    expect(gone?.design).toBeUndefined();
    expect(derive([attack({ mapEffect: 'own' })])).toMatchObject([{ style: 'slash' }]);
  });
});
