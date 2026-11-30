import { describe, expect, it } from 'vitest';
import { monsterSpells } from '../../src/engine';
import { loadSrdCompendium } from '../../src/srd';

const srd = loadSrdCompendium();
const spellsOf = (id: string) => {
  const creature = srd.creatures.find((c) => c.id === id);
  if (!creature) throw new Error(id);
  return monsterSpells(creature);
};

describe('monster spells (note 0067)', () => {
  it('DC, attack, level and uses come from the block', () => {
    expect(spellsOf('adult_red_dragon').find((s) => s.spellId === 'scorching_ray')).toMatchObject({ saveDc: 20, attackBonus: 12, use: undefined });
    expect(spellsOf('lich').find((s) => s.spellId === 'fireball')).toMatchObject({ ability: 'int', saveDc: 20, level: 5, use: undefined });
    expect(spellsOf('lich').find((s) => s.spellId === 'chain_lightning')?.use).toEqual({ id: 'spell_chain_lightning', perDay: 1 });
    expect(spellsOf('mage').find((s) => s.spellId === 'mage_armor')?.note).toBe('included in AC');
    expect(spellsOf('adult_silver_dragon').find((s) => s.spellId === 'shapechange')?.noConcentration).toBe(true);
    expect(spellsOf('mage').find((s) => s.spellId === 'fly')?.noConcentration).toBe(false);
    expect(spellsOf('wolf')).toEqual([]);
  });

  it('every monster spell is in the compendium, and the structured ones have a published DC or attack bonus', () => {
    for (const creature of srd.creatures) {
      for (const action of creature.actions) {
        if (action.kind !== 'spellcasting') continue;
        for (const s of action.spells) {
          const spell = srd.spells.find((x) => x.id === s.spellId);
          expect(spell, `${creature.id}/${s.spellId}`).toBeDefined();
          if (spell?.resolution.some((p) => p.kind === 'attack' || p.kind === 'save')) expect(action.dc ?? action.toHit, creature.id).toBeDefined();
        }
      }
    }
  });

  /** Ações que conjuram (nota 0096). */
  it('actions that cast: their own ability and DC, or the Spellcasting ones, and the use of the action', () => {
    expect(spellsOf('adult_white_dragon').find((s) => s.spellId === 'fear')).toMatchObject({ ability: 'cha', saveDc: 14, action: { id: 'frightful_presence', limit: { per: 'turn', count: 1 } } });
    // "Using the same spellcasting ability as Spellcasting": a CD do Spellcasting do lich.
    const lich = spellsOf('lich');
    expect(lich.find((s) => s.spellId === 'fear')).toMatchObject({ ability: 'int', saveDc: lich.find((s) => s.spellId === 'fireball')?.saveDc, action: { id: 'frightening_gaze' } });
    expect(spellsOf('solar').filter((s) => s.action?.id === 'divine_aid').map((s) => [s.spellId, s.level])).toEqual([['cure_wounds', 2], ['lesser_restoration', undefined], ['remove_curse', undefined]]);
    // O mago conjura Misty Step pela ação, não pelo Spellcasting.
    expect(spellsOf('mage').filter((s) => s.spellId === 'misty_step')).toMatchObject([{ action: { id: 'misty_step', limit: { per: 'day', count: 3 } } }]);
  });

  it('every action that casts resolves into spells of the compendium', () => {
    for (const creature of srd.creatures) {
      const spells = monsterSpells(creature);
      for (const action of creature.actions) {
        if (action.kind !== 'text' || !action.casts) continue;
        const listed = spells.filter((s) => s.action?.id === action.id);
        expect(listed.map((s) => s.spellId), `${creature.id}/${action.id}`).toEqual(action.casts.spells.map((s) => s.spellId));
        for (const s of listed) expect(srd.spells.some((x) => x.id === s.spellId), s.spellId).toBe(true);
      }
    }
  });
});
