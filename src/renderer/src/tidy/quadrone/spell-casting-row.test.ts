import { describe, expect, it } from 'vitest';
import { canCastSpellRow, spellCastRowKey, visibleSpellCastRow } from './spell-casting-row';
import type { SpellbookRow, SpellbookSection } from './spellbook';

const spell: SpellbookRow = { id: 'shield', name: 'Shield', level: 1, ritual: false, concentration: false, castable: true, prepared: true, sourceKey: 'spell:class:wizard:1' };
const section: SpellbookSection = { key: 'spell:class:wizard:1', title: 'Wizard', rows: [spell] };
const grant = { ...spell, sourceKey: 'spell:grant:Feat', prepared: undefined };
const key = spellCastRowKey(section.key, spell);
const visible = (sections: SpellbookSection[] = [section], hidden: string[] = [], collapsed = new Set<string>(), canEdit = true, hasForm = true, canCast: boolean | undefined = true) =>
  visibleSpellCastRow(key, sections, hidden, collapsed, canEdit, hasForm, canCast);

describe('inline host spell casting', () => {
  it('keys each source and section independently, even for identical spell IDs', () => {
    expect(spellCastRowKey(section.key, grant)).not.toBe(key);
    expect(spellCastRowKey('spell:custom:Other', spell)).not.toBe(key);
    expect(spellCastRowKey(section.key, { ...spell })).toBe(key);
  });
  it('honors authoritative eligibility, permissions and older host metadata', () => {
    expect(canCastSpellRow(spell, true, true, undefined)).toBe(true);
    expect(canCastSpellRow({ ...spell, prepared: false, ritual: true }, true, true, true)).toBe(true);
    expect(canCastSpellRow({ ...spell, castable: false }, true, true, true)).toBe(false);
    expect(canCastSpellRow(spell, false, true, true)).toBe(false);
    expect(canCastSpellRow(spell, true, false, true)).toBe(false);
    expect(canCastSpellRow(spell, true, true, false)).toBe(false);
  });
  it('closes when the row is filtered, collapsed, hidden, moved, or no longer castable', () => {
    expect(visible()).toBe(true);
    expect(visible([])).toBe(false);
    expect(visible([section], [section.key])).toBe(false);
    expect(visible([section], [], new Set([section.key]))).toBe(false);
    expect(visible([{ ...section, key: 'spell:custom:Other' }])).toBe(false);
    expect(visible([{ ...section, rows: [grant] }])).toBe(false);
    expect(visible([{ ...section, rows: [{ ...spell, castable: false }] }])).toBe(false);
    expect(visible([section], [], new Set(), false)).toBe(false);
    expect(visible([section], [], new Set(), true, false)).toBe(false);
    expect(visible([section], [], new Set(), true, true, false)).toBe(false);
  });
});
