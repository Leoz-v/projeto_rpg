import { describe, expect, it } from 'vitest';
import type { TableView } from '../../../shared/ipc';
import { NO_CONDITIONS, type SessionCharacter, type Token } from '../../../shared/protocol';
import { makeToken } from '../../../shared/protocol/test-fixtures';
import { buildActiveEffects, buildCharacterActiveEffects, resolveActiveEffectsToken } from './active-effects-model';

const MAP_ID = '00000000-0000-4000-8000-000000000010';
const OTHER_MAP_ID = '00000000-0000-4000-8000-000000000011';
const GM_ID = '00000000-0000-4000-8000-000000000100';
const PLAYER_ID = '00000000-0000-4000-8000-000000000101';
const OTHER_PLAYER_ID = '00000000-0000-4000-8000-000000000102';
const CHAR_ID = '00000000-0000-4000-8000-000000000200';
const HERO_TOKEN_ID = '00000000-0000-4000-8000-000000000001';
const GOBLIN_TOKEN_ID = '00000000-0000-4000-8000-000000000002';

function makeCharacter(overrides: Partial<SessionCharacter> = {}): SessionCharacter {
  return {
    id: CHAR_ID,
    name: 'Thorin',
    ownerId: PLAYER_ID,
    choices: [],
    inventory: [],
    adjustments: [],
    hp: { current: 24, temp: 0 },
    deathSaves: { successes: 0, failures: 0 },
    hitDiceSpent: {},
    spellSlotsSpent: {},
    resourcesSpent: {},
    conditions: NO_CONDITIONS,
    concentration: null,
    inspiration: null,
    heroicInspiration: false,
    portrait: null,
    crafting: [],
    ...overrides,
  } as SessionCharacter;
}

function makeView({
  role = 'gm',
  playerId = role === 'gm' ? GM_ID : PLAYER_ID,
  tokens = [],
  characters = [],
  combat = null,
}: {
  role?: 'gm' | 'player';
  playerId?: string;
  tokens?: Token[];
  characters?: SessionCharacter[];
  combat?: TableView['state']['combat'];
} = {}): TableView {
  return {
    info: {
      mode: role === 'gm' ? 'host' : 'client',
      role,
      playerId,
      campaignName: 'Teste',
    },
    chatFrom: 0,
    state: {
      campaign: { id: '00000000-0000-4000-8000-000000000000', name: 'Teste', createdAt: '2026-01-01T00:00:00Z' },
      players: {},
      maps: {},
      activeMapId: MAP_ID,
      tokens: Object.fromEntries(tokens.map((t) => [t.id, t])),
      characters: Object.fromEntries(characters.map((c) => [c.id, c])),
      combat,
      chat: [],
      proposals: {},
      pendingSaves: {},
      pendingAttacks: {},
      pendingInspirations: {},
      pendingZeroHp: {},
      templates: {},
      homebrew: { species: [], backgrounds: [], classes: [], subclasses: [], feats: [], spells: [], items: [], monsters: [] },
    },
  } as unknown as TableView;
}

describe('resolveActiveEffectsToken', () => {
  it('returns the last selected token on the active map', () => {
    const hero = makeToken({ id: HERO_TOKEN_ID, mapId: MAP_ID, name: 'Thorin' });
    const goblin = makeToken({ id: GOBLIN_TOKEN_ID, mapId: MAP_ID, name: 'Goblin' });
    const offMap = makeToken({ id: '00000000-0000-4000-8000-000000000003', mapId: OTHER_MAP_ID, name: 'Longe' });
    const view = makeView({ tokens: [hero, goblin, offMap] });

    expect(resolveActiveEffectsToken(view, [HERO_TOKEN_ID, GOBLIN_TOKEN_ID])?.id).toBe(GOBLIN_TOKEN_ID);
    expect(resolveActiveEffectsToken(view, [HERO_TOKEN_ID, offMap.id])?.id).toBe(HERO_TOKEN_ID);
  });

  it('falls back to the player character token when nothing is selected, but returns null for GM', () => {
    const char = makeCharacter();
    const hero = makeToken({ id: HERO_TOKEN_ID, mapId: MAP_ID, name: 'Thorin', characterId: CHAR_ID, ownerIds: [PLAYER_ID] });
    const goblin = makeToken({ id: GOBLIN_TOKEN_ID, mapId: MAP_ID, name: 'Goblin' });

    const playerView = makeView({ role: 'player', playerId: PLAYER_ID, tokens: [goblin, hero], characters: [char] });
    expect(resolveActiveEffectsToken(playerView, [])?.id).toBe(HERO_TOKEN_ID);

    const gmView = makeView({ role: 'gm', tokens: [goblin, hero], characters: [char] });
    expect(resolveActiveEffectsToken(gmView, [])).toBeNull();
  });
});

describe('buildActiveEffects', () => {
  it('groups temporary and passive effects across all sources for a character token', () => {
    const char = makeCharacter({
      concentration: { spellId: 'bless', name: 'Bless' },
      conditions: {
        active: [
          { condition: 'poisoned', until: { at: 'turn_end', tokenId: GOBLIN_TOKEN_ID, round: 3 } },
          { condition: 'prone' },
        ],
        exhaustion: 2,
      },
      adjustments: [
        {
          id: 'adj-spell',
          name: 'Mage Armor',
          spell: { characterId: CHAR_ID, spellId: 'mage_armor' },
          effects: [{ type: 'flat_bonus', target: 'ac', value: 3 }],
        },
        {
          id: 'adj-gm',
          name: 'Bênção do Templo',
          effects: [{ type: 'resistance', damageType: 'fire' }],
        },
      ],
    });
    const hero = makeToken({ id: HERO_TOKEN_ID, mapId: MAP_ID, name: 'Thorin', characterId: CHAR_ID, ownerIds: [PLAYER_ID] });
    const goblin = makeToken({ id: GOBLIN_TOKEN_ID, mapId: MAP_ID, name: 'Goblin' });
    const combat: TableView['state']['combat'] = {
      round: 2,
      turn: 0,
      combatants: [
        { tokenId: HERO_TOKEN_ID, initiative: 15, modifier: 2 },
        { tokenId: GOBLIN_TOKEN_ID, initiative: 12, modifier: 1 },
      ],
      effects: [
        { id: 'timed-1', kind: 'vex', sourceTokenId: GOBLIN_TOKEN_ID, targetTokenId: HERO_TOKEN_ID, until: { at: 'turn_end', tokenId: GOBLIN_TOKEN_ID, round: 2 } },
        { id: 'timed-2', kind: 'resistance', damageType: 'cold', sourceTokenId: HERO_TOKEN_ID, targetTokenId: HERO_TOKEN_ID, until: { at: 'turn_start', tokenId: HERO_TOKEN_ID, round: 3 } },
      ],
    };

    const playerView = makeView({ role: 'player', playerId: PLAYER_ID, tokens: [hero, goblin], characters: [char], combat });
    const grouped = buildActiveEffects(playerView, hero);

    expect(grouped.temporary.map((e) => e.name)).toEqual(['Bless', 'Envenenado', 'Vex', 'Resistência a Frio', 'Mage Armor']);
    expect(grouped.passive.map((e) => e.name)).toEqual(['Caído', 'Exaustão 2', 'Bênção do Templo']);

    // Exhaustion carries level badge and D&D 2024 penalty summary
    const exhaustion = grouped.passive.find((e) => e.id === 'exhaustion');
    expect(exhaustion?.badge).toEqual({ kind: 'level', text: '2' });
    expect(exhaustion?.description).toContain('−4');
    expect(exhaustion?.description).toContain('−10 ft');

    // Player can end their own spell adjustment, but cannot remove a plain GM adjustment
    const spellAdj = grouped.temporary.find((e) => e.id === 'adjustment:adj-spell');
    const gmAdj = grouped.passive.find((e) => e.id === 'adjustment:adj-gm');
    expect(spellAdj?.action?.intent).toEqual({ kind: 'adjustment.remove', data: { characterId: CHAR_ID, adjustmentId: 'adj-spell' } });
    expect(gmAdj?.action).toBeUndefined();

    // GM can remove the GM adjustment
    const gmView = makeView({ role: 'gm', tokens: [hero, goblin], characters: [char], combat });
    const gmGrouped = buildActiveEffects(gmView, hero);
    expect(gmGrouped.passive.find((e) => e.id === 'adjustment:adj-gm')?.action?.intent).toEqual({
      kind: 'adjustment.remove',
      data: { characterId: CHAR_ID, adjustmentId: 'adj-gm' },
    });
  });

  it('shows spell-bound conditions as temporary and labels concentration only for the actual caster', () => {
    const char = makeCharacter({
      concentration: { spellId: 'invisibility', name: 'Invisibility' },
      conditions: { exhaustion: 0, active: [
        { condition: 'invisible', spell: { characterId: CHAR_ID, spellId: 'invisibility' } },
        { condition: 'restrained', spell: { tokenId: GOBLIN_TOKEN_ID, spellId: 'entangle' } },
        { condition: 'blinded', spell: { tokenId: GOBLIN_TOKEN_ID, spellId: 'invisibility' } },
        { condition: 'poisoned' },
      ] },
    });
    const caster = makeToken({ id: GOBLIN_TOKEN_ID, mapId: MAP_ID, name: 'Outro conjurador', concentration: { spellId: 'entangle', name: 'Entangle' } });
    const view = makeView({ characters: [char], tokens: [caster] });
    const grouped = buildCharacterActiveEffects(view, CHAR_ID);
    expect(grouped.temporary.map(({ id, durationLabel }) => [id, durationLabel])).toEqual([
      ['concentration:invisibility', 'Concentração'],
      ['condition:invisible', 'Concentração'],
      ['condition:restrained', 'Concentração'],
      ['condition:blinded', 'Até a magia acabar'],
    ]);
    expect(grouped.passive.map(row => row.id)).toEqual(['condition:poisoned']);
  });

  it('handles monster token concentration and spell effects with tokenId intents and permission gating', () => {
    const goblin = makeToken({
      id: GOBLIN_TOKEN_ID,
      mapId: MAP_ID,
      name: 'Goblin Xamã',
      concentration: { spellId: 'bane', name: 'Bane' },
      spellEffects: [
        {
          id: 'eff-1',
          name: 'Faerie Fire',
          effects: [{ type: 'disadvantage', target: 'skill.stealth' }],
        },
      ],
    });

    const gmView = makeView({ role: 'gm', tokens: [goblin] });
    const gmGrouped = buildActiveEffects(gmView, goblin);
    expect(gmGrouped.temporary).toHaveLength(2);
    expect(gmGrouped.temporary[0]?.action?.intent).toEqual({ kind: 'concentration.end', data: { tokenId: GOBLIN_TOKEN_ID } });
    expect(gmGrouped.temporary[1]?.action?.intent).toEqual({ kind: 'token.effect_remove', data: { tokenId: GOBLIN_TOKEN_ID, effectId: 'eff-1' } });

    const bystanderView = makeView({ role: 'player', playerId: OTHER_PLAYER_ID, tokens: [goblin] });
    const bystanderGrouped = buildActiveEffects(bystanderView, goblin);
    expect(bystanderGrouped.temporary).toHaveLength(2);
    expect(bystanderGrouped.temporary.every((e) => e.action === undefined)).toBe(true);
  });
});

describe('buildCharacterActiveEffects', () => {
  it('shows character-owned effects without a map token and respects viewer permissions', () => {
    const character = makeCharacter({ concentration: { spellId: 'bless', name: 'Bless' }, conditions: { active: [{ condition: 'prone' }], exhaustion: 1 } });
    const owner = buildCharacterActiveEffects(makeView({ role: 'player', characters: [character] }), CHAR_ID);
    expect(owner.temporary[0]?.action?.intent).toEqual({ kind: 'concentration.end', data: { characterId: CHAR_ID } });
    expect(owner.passive.map(e => e.id)).toEqual(['condition:prone', 'exhaustion']);
    const other = buildCharacterActiveEffects(makeView({ role: 'player', playerId: OTHER_PLAYER_ID, characters: [character] }), CHAR_ID);
    expect([...other.temporary, ...other.passive].every(e => e.action === undefined)).toBe(true);
    expect(buildCharacterActiveEffects(makeView(), CHAR_ID)).toEqual({ temporary: [], passive: [] });
  });
  it('includes timed effects only for an unambiguous active-map combat token', () => {
    const character = makeCharacter();
    const hero = makeToken({ id: HERO_TOKEN_ID, mapId: MAP_ID, characterId: CHAR_ID });
    const duplicate = makeToken({ id: GOBLIN_TOKEN_ID, mapId: MAP_ID, characterId: CHAR_ID });
    const combat: NonNullable<TableView['state']['combat']> = { round: 1, turn: 0, combatants: [{ tokenId: hero.id, initiative: 10, modifier: 0 }], effects: [
      { id: 'vex', kind: 'vex', sourceTokenId: duplicate.id, targetTokenId: hero.id, until: { at: 'turn_end', tokenId: duplicate.id, round: 1 } },
    ] };
    const single = makeView({ characters: [character], tokens: [hero, duplicate], combat });
    expect(buildCharacterActiveEffects(single, CHAR_ID).temporary.map(e => e.id)).toEqual(['timed:vex']);
    const ambiguous = makeView({ characters: [character], tokens: [hero, duplicate], combat: { ...combat, combatants: [...combat.combatants, { tokenId: duplicate.id, initiative: 5, modifier: 0 }] } });
    expect(buildCharacterActiveEffects(ambiguous, CHAR_ID).temporary).toEqual([]);
  });
});

describe('effect document actions', () => {
  it('offers duplication only for standalone GM adjustments, without dropping linked lifecycle metadata', () => {
    const plain = { id: 'manual', name: 'Blessing', effects: [{ type: 'flat_bonus' as const, target: 'ac' as const, value: 1 }] };
    const character = makeCharacter({ adjustments: [plain, { ...plain, id: 'weapon', weapon: 'sword-instance', oneAttack: true }, { ...plain, id: 'spell', spell: { characterId: CHAR_ID, spellId: 'bless' } }] });
    const gm = buildCharacterActiveEffects(makeView({ characters: [character] }), CHAR_ID);
    expect(gm.passive[0]?.duplicateAction?.intent).toEqual({ kind: 'adjustment.add', data: { characterId: CHAR_ID, name: 'Cópia de Blessing', effects: plain.effects } });
    expect(gm.temporary.find(row => row.id === 'adjustment:weapon')).toMatchObject({ sourceInstanceId: 'sword-instance', durationLabel: 'Próximo ataque' });
    expect(gm.temporary.every(row => !row.duplicateAction)).toBe(true);
    const player = buildCharacterActiveEffects(makeView({ role: 'player', characters: [character] }), CHAR_ID);
    expect([...player.temporary, ...player.passive].every(row => !row.duplicateAction)).toBe(true);
  });
});

describe('structured effect summaries', () => {
  it('projects current declarative changes and lifecycle pills without synthetic Foundry fields', () => {
    const character = makeCharacter({ adjustments: [{ id: 'rage', name: 'Rage', effects: [{ type: 'flat_bonus', target: 'ac', value: 2 }, { type: 'resistance', damageType: 'fire' }], feature: { id: 'rage', endsOn: ['incapacitated', 'heavy_armor'], noSpells: true } }] });
    const groups = buildCharacterActiveEffects(makeView({ characters: [character] }), CHAR_ID);
    const row = groups.temporary[0];
    expect(row?.changes?.map(change => change.key)).toEqual(['flat_bonus', 'resistance']);
    expect(row?.changes?.[0]?.value).toContain('target: ac');
    expect(row?.changes?.[0]?.value).toContain('value: 2');
    expect(row?.pills?.map(pill => pill.label)).toEqual(['Característica ativa', 'Termina: Incapacitado', 'Termina: Armadura pesada', 'Impede conjuração']);
    expect(buildCharacterActiveEffects(makeView({ characters: [makeCharacter()] }), CHAR_ID).temporary).toEqual([]);
  });
});

it('keeps standalone learned spells out of token statuses without hiding real adjustments from the sheet', () => {
  const grant = { id: 'grant', name: 'Compêndio: Light', effects: [{ type: 'grant_spell' as const, spellId: 'light', ability: 'int' as const, uses: 'at_will' as const }], gmManual: true as const };
  const mixed = { ...grant, id: 'mixed', effects: [...grant.effects, { type: 'flat_bonus' as const, target: 'ac' as const, value: 1 }] };
  const linked = { ...grant, id: 'linked', gmManual: undefined, spell: { characterId: CHAR_ID, spellId: 'light' } };
  const hero = makeToken({ id: HERO_TOKEN_ID, mapId: MAP_ID, characterId: CHAR_ID });
  const view = makeView({ tokens: [hero], characters: [makeCharacter({ adjustments: [grant, mixed, linked] })] });
  const statuses = buildActiveEffects(view, hero);
  expect(statuses.passive.map(row => row.id)).toEqual(['adjustment:mixed']);
  expect(statuses.temporary.map(row => row.id)).toEqual(['adjustment:linked']);
  expect(buildCharacterActiveEffects(view, CHAR_ID).passive.map(row => row.id)).toEqual(['adjustment:grant', 'adjustment:mixed']);
});
