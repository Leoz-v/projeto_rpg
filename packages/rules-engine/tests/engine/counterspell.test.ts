import { describe, expect, it } from 'vitest';
import { checkActionCasts, counterable, counterRefundsSlot, creatureTraits, monsterSpells, spellcastingOf, spellReflected, spellReflectionOf } from '../../src/engine';
import { ActionCastsSchema, EffectSchema, MonsterReactionSchema, SpellSchema, spellReactionProfile } from '../../src/schemas';
import { initialSpellPartIndices } from '../../src/engine/spells';
import { loadSrdCompendium } from '../../src/srd';

const srd = loadSrdCompendium();
const creature = (id: string) => {
  const found = srd.creatures.find((c) => c.id === id);
  if (!found) throw new Error(id);
  return found;
};
const spell = (id: string) => {
  const found = srd.spells.find((s) => s.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe('Counterspell (note 0138)', () => {
  it('counters spells with any component; the slot comes back only when one was used', () => {
    expect(counterable(spell('fireball'))).toBe(true);
    expect(counterable({ components: { verbal: false, somatic: false } })).toBe(false);
    expect(counterable({ components: { verbal: false, somatic: false, material: 'a pebble' } })).toBe(true);
    expect(counterRefundsSlot({ slot: { level: 3 } })).toBe(true);
    expect(counterRefundsSlot('free')).toBe(false);
    expect(counterRefundsSlot('ritual')).toBe(false);
    expect(counterRefundsSlot({ item: 'Wand of Fireballs' })).toBe(false);
  });

  it("Protective Magic counters with the block's Spellcasting DC", () => {
    for (const [id, dc] of [['mage', 14], ['archmage', 17], ['lich', 20]] as const) {
      const block = creature(id);
      const action = block.actions.find((a) => a.id === 'protective_magic');
      expect(action?.kind === 'text' && action.reaction?.counterspell).toBe(true);
      expect(spellcastingOf(block)?.saveDc).toBe(dc);
    }
    expect(spellcastingOf(creature('goblin_warrior'))).toBeUndefined();
    expect(MonsterReactionSchema.safeParse({ trigger: 'hit', acBonus: 5, counterspell: true }).success).toBe(true);
  });
});

describe('Hellfire Spellcasting (note 0138)', () => {
  const options = monsterSpells(creature('pit_fiend')).filter((s) => s.action?.id === 'hellfire_spellcasting');

  it('imports two Fireballs, either one swappable for Hold Monster or Wall of Fire', () => {
    expect(options.map((o) => [o.spellId, o.level, o.replaces, o.saveDc])).toEqual([
      ['fireball', 5, undefined, 21],
      ['hold_monster', 7, true, 21],
      ['wall_of_fire', undefined, true, 21],
    ]);
    expect(options[0]?.action).toMatchObject({ count: 2, limit: { recharge: 4 } });
  });

  it('accepts up to two spells with at most one swap', () => {
    expect(checkActionCasts(options, ['fireball', 'fireball'])).toEqual({ ok: true });
    expect(checkActionCasts(options, ['fireball', 'wall_of_fire'])).toEqual({ ok: true });
    expect(checkActionCasts(options, ['fireball'])).toEqual({ ok: true });
    expect(checkActionCasts(options, ['hold_monster', 'wall_of_fire'])).toEqual({ ok: false, error: 'Só uma das magias pode ser trocada' });
    expect(checkActionCasts(options, ['fireball', 'fireball', 'fireball'])).toEqual({ ok: false, error: 'Esta ação conjura até 2 magias' });
    expect(checkActionCasts(options, ['fireball', 'cone_of_cold'])).toEqual({ ok: false, error: 'Magia fora da ação' });
    expect(checkActionCasts(monsterSpells(creature('mage')).filter((s) => s.action === undefined), ['fireball', 'fly'])).toEqual({ ok: false, error: 'Esta ação conjura uma magia só' });
  });

  it('the schema keeps the swap with a count and a main spell', () => {
    expect(ActionCastsSchema.safeParse({ spells: [{ spellId: 'fireball', replaces: true }], count: 2 }).success).toBe(false);
    expect(ActionCastsSchema.safeParse({ spells: [{ spellId: 'fireball' }, { spellId: 'fly', replaces: true }] }).success).toBe(false);
  });
});

describe('Reflective Carapace (note 0138)', () => {
  const traits = creatureTraits(creature('tarrasque'));

  it('reflects Magic Missile and ranged spell attacks, not melee ones or saves', () => {
    expect(spellReflectionOf(traits, { spellId: 'magic_missile' })).toMatchObject({ name: 'Reflective Carapace', die: 6, reflectOn: 6 });
    expect(spellReflectionOf(traits, { spellId: 'scorching_ray', attackRange: 'ranged' })).toBeDefined();
    expect(spellReflectionOf(traits, { spellId: 'shocking_grasp', attackRange: 'melee' })).toBeUndefined();
    expect(spellReflectionOf(traits, { spellId: 'fireball' })).toBeUndefined();
    expect(spellReflectionOf(creatureTraits(creature('goblin_warrior')), { spellId: 'magic_missile' })).toBeUndefined();
  });

  it('only the 6 sends the spell back', () => {
    const reflection = spellReflectionOf(traits, { spellId: 'magic_missile' });
    if (!reflection) throw new Error('sem traço');
    expect([1, 2, 3, 4, 5, 6].map((roll) => spellReflected(reflection, roll))).toEqual([false, false, false, false, false, true]);
    expect(EffectSchema.safeParse({ type: 'spell_reflection', spellIds: [], die: 6, reflectOn: 6 }).success).toBe(false);
    expect(EffectSchema.safeParse({ type: 'spell_reflection', spellIds: ['magic_missile'], die: 6, reflectOn: 7 }).success).toBe(false);
  });
});

describe('catalog-driven spell reactions (P7.7a)', () => {
  it('recognizes imported Counterspell by declared capability, never by name', () => {
    const original = spell('counterspell');
    const imported = SpellSchema.parse({ ...original, id: 'world_counterspell', castingTime: '1 reaction (when you see a creature casting)', reaction: { kind: 'counterspell' } });
    expect(spellReactionProfile(imported)).toEqual({ kind: 'counterspell' });
    expect(spellReactionProfile({ ...imported, reaction: undefined })).toBeUndefined();
    expect(spellReactionProfile(original)).toEqual({ kind: 'counterspell' });
    expect(SpellSchema.safeParse({ ...imported, castingTime: '1 action' }).success).toBe(false);
    expect(SpellSchema.safeParse({ ...imported, level: 1 }).success).toBe(false);
    expect(SpellSchema.safeParse({ ...imported, reaction: { kind: 'script' } }).success).toBe(false);
  });
  it('recognizes imported Shield and preserves its specific negated IDs', () => {
    const original = spell('shield');
    const imported = SpellSchema.parse({ ...original, id: 'world_shield', castingTime: '1 reaction (when hit)' });
    expect(spellReactionProfile(imported)).toMatchObject({ kind: 'shield', negates: ['magic_missile'] });
    expect(initialSpellPartIndices(imported)).toEqual([]);
  });
  it('does not automatically resolve native reaction damage during initial casting', () => {
    const fixture = SpellSchema.parse({ ...spell('hellish_rebuke'), castingTime: '1 reaction (when damaged)' });
    expect(initialSpellPartIndices(fixture)).toEqual([]);
  });
});
