import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import type { SessionCharacter, PartyGroup } from '../shared/protocol';
import type { TableView } from '../shared/ipc';
import { groupSheetSnapshot } from './group-sheet-snapshot';

const compendium = loadSrdCompendium();
const draft = (overrides: Partial<SessionCharacter> = {}): SessionCharacter => ({
  id: randomUUID(),
  ownerId: randomUUID(),
  name: 'Thorin',
  baseScores: { method: 'standard_array', scores: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 } },
  rolledScores: null,
  steps: [],
  inventory: { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] },
  hp: { damage: 0, temp: 0 },
  adjustments: [],
  conditions: { active: [], exhaustion: 0 },
  deathSaves: { successes: 0, failures: 0, stable: false, dead: false },
  concentration: null,
  hitDiceSpent: {},
  spellSlotsSpent: { byLevel: {}, pact: 0 },
  resourcesSpent: {},
  inspiration: null,
  marks: {},
  heroicInspiration: false,
  form: null,
  portrait: null,
  crafting: [],
  ...overrides,
});

describe('main process group snapshot', () => {
  const own = draft({ownerId:'player'});
  const other = draft({ownerId:'another-player'});
  const outside = draft({ownerId:'player'});
  const unavailable = draft({ownerId:'player',baseScores:null});
  const group: PartyGroup = {
    id:'group', name:'Grupo', description:'', revision:3, memberIds:[own.id,other.id,unavailable.id],
    inventory:{items:[],currency:{cp:0,sp:0,ep:0,gp:0,pp:0}},
  };
  const view = {
    rev:9, info:{role:'player',playerId:'player'},
    state:{campaign:{id:'campaign'}, characters:Object.fromEntries([own,other,outside,unavailable].map(member=>[member.id,member])), groups:{[group.id]:group}},
  } as TableView;

  it('derives only owned group members and stamps inventory and session identity', () => {
    const result = groupSheetSnapshot(view,group,compendium);
    expect(result.members.map(member=>member.id)).toEqual([own.id]);
    expect(result).toMatchObject({campaignId:'campaign',playerId:'player',role:'player',groupId:'group',viewRevision:9,inventory:{revision:3,items:[]}});
  });
  it('allows GM to derive all group members with available sheets, but never outsiders', () => {
    expect(groupSheetSnapshot({...view,info:{...view.info,role:'gm'}},group,compendium).members.map(member=>member.id)).toEqual([own.id,other.id]);
  });
});
