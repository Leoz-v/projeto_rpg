import { describe, expect, it } from 'vitest';
import type { MonsterSpellEntry } from '../host-api';
import { npcSpellChatMessage, npcMatchesSpellFilters, npcSpellcastingProfiles, npcSpellReference, npcSpellRoll, npcSpellTime } from './npc-spell-presentation';
import { npcSpellRows } from './NpcStatblockTables';

const base: MonsterSpellEntry = {
  spellId: 'fireball', name: 'Fireball', level: 4, concentration: false, structured: true,
  use: { id: 'spell_fireball', perDay: 2 },
  casting: { ability: 'int', modifier: 3, attackBonus: 6, saveDc: 14 },
  presentation: { level: 3, school: 'evocation', classNames: ['Sorcerer', 'Wizard'], castingTime: 'Action', components: 'V, S, M', body: 'Fire spreads.', resolutions: [{ kind: 'save', saveAbility: 'dex' }] },
};

describe('NPC spellbook presentation', () => {
  it('uses the actual cast level and published DC, not base spell level or PC slots', () => {
    expect(npcSpellRoll(base)).toBe('CD 14 DES');
    expect(npcSpellReference(base, 'token')).toMatchObject({ name: 'Fireball', details: { level: 4, baseLevel: 3, school: 'evocation', classes: 'Sorcerer, Wizard' }, description: 'Fire spreads.' });
    expect(npcSpellRoll({ ...base, casting: undefined })).toBe('-');
    expect(npcSpellRoll({ ...base, presentation: { resolutions: [{ kind: 'attack' }] } })).toBe('+6');
  });

  it('filters the action timing, not the underlying spell timing, and actual concentration', () => {
    const action = { ...base, action: { id: 'quick', name: 'Quick magic' }, activation: 'bonus_action' };
    expect(npcSpellTime(action)).toBe('Bonus Action');
    expect(npcMatchesSpellFilters(action, { bonus: true, action: false })).toBe(true);
    expect(npcMatchesSpellFilters(action, { reaction: true })).toBe(false);
    expect(npcMatchesSpellFilters({ ...action, concentration: false, presentation: { ...base.presentation, concentration: true } }, { concentration: true })).toBe(false);
  });

  it('preserves separate action sources and deduplicates only identical casting profiles', () => {
    const other = { ...base, action: { id: 'special', name: 'Special' }, casting: { ability: 'wis' as const, modifier: 4, attackBonus: 8, saveDc: 16 } };
    expect(npcSpellRows([base, other])).toHaveLength(2);
    expect(npcSpellcastingProfiles([base, other, base])).toHaveLength(2);
  });
});
it('projects a formula for the particular part, and retains a casting row for manual spells',()=>{
  const structured={...base,presentation:{...base.presentation,resolutions:[{kind:'save',saveAbility:'dex',formula:'9d6'}]}};
  expect(npcSpellReference(structured,'token').activities).toMatchObject([{type:'save',damage:'9d6'}]);
  expect(npcSpellReference({...base,presentation:{...base.presentation,resolutions:[]}},'token').activities).toMatchObject([{type:'cast',name:'Conjurar magia'}]);
});

it('shows native declared spell effects in NPC reference windows without independent active effect controls', () => {
  const entry: MonsterSpellEntry = { ...base, presentation: { ...base.presentation,
    duration: '1 minute', effectDeclarations: [{ kind: 'condition', conditions: ['invisible'], conditionsEnd: 'caster_turn_end' }] } };
  expect(npcSpellReference(entry, 'token').effects).toMatchObject([{ name: 'Invisível', durationText: 'Fim do próximo turno do conjurador', declarationCategory: 'condition' }]);
  expect(npcSpellReference(entry, 'token').effects?.[0]?.configuration).toBeUndefined();
});

it('shares the same visible spell metadata from NPC rows and the reference, never block notes', () => {
  const entry: MonsterSpellEntry = {...base, note:'Private block note', action:{id:'quick',name:'Quick magic'},
    activation:'bonus_action', presentation:{...base.presentation,range:'150 feet',chatDescription:'Short public prose'}};
  expect(npcSpellChatMessage(entry)).toBe('Magia: Fireball\n\nNível: 4º círculo\nEscola: Evocação\nConjuração: Bonus Action\nAlcance: 150 feet\nComponentes: V, S, M\nSalvaguarda: Destreza\n\nShort public prose');
  expect(npcSpellChatMessage({...entry,presentation:{...base.presentation,chatDescription:' '}})).toContain('Fire spreads.');
  expect(npcSpellChatMessage(entry)).not.toContain('Private block note');
  expect(npcSpellReference(entry,'token').chatDescription).toBe('Short public prose');
  expect(npcSpellReference(base,'token').chatDescription).toBeUndefined();
});
