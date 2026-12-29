import { describe, expect, it } from 'vitest';
import { spellbookSections, hasSpellFilters, toggleSpellFilter, spellDescription, spellChatMessage, spellPreparationPresentation, wizardPreparationLimit, wizardPreparationSelection, toggleWizardPreparation, spellPreparationClass } from './spellbook';
import type { ProjetoRpgDerivedSheet } from './host-api';

const stat = { total: 0, parts: [] };
const casting: ProjetoRpgDerivedSheet['spellcasting'] = {
  classes: [{ classId: 'wizard', ability: 'int', saveDc: stat, attack: stat, preparedSpells: 2,
    cantrips: ['light'], spells: ['shield', 'alarm', 'shield'] }],
  granted: [{ spellId: 'shield', source: { name: 'Feat' } }],
  concentration: ['light'], slots: [],
  castable: [{ spellId: 'alarm', level: 1, ritual: true, concentration: false },
    { spellId: 'shield', level: 1, ritual: false, concentration: false },
    { spellId: 'other', level: 2, ritual: false, concentration: false }],
};
const names = { wizard: 'Wizard', light: 'Light', alarm: 'Alarm', shield: 'Shield', other: 'Other' };

describe('host-derived spellbook sections', () => {
  it('keeps class and granted sources, deduplicates each section and includes other castable spells', () => {
    const sections = spellbookSections(casting, names, '', 'all', 'level');
    expect(sections.map(s => s.rows.map(r => r.id))).toEqual([['light', 'alarm', 'shield'], ['shield'], ['other']]);
    expect(sections[0]?.rows[0]?.castable).toBe(false);
  });
  it('filters by ritual, concentration and source without inventing casting data', () => {
    expect(spellbookSections(casting, names, '', 'ritual', 'name').flatMap(s => s.rows.map(r => r.id))).toEqual(['alarm']);
    expect(spellbookSections(casting, names, '', 'concentration', 'name').flatMap(s => s.rows.map(r => r.id))).toEqual(['light']);
    expect(spellbookSections(casting, names, 'feat', 'all', 'name').map(s => s.key)).toEqual(['grant:Feat']);
  });
  it('supports older hosts without castable metadata', () => {
    const { castable: _castable, ...legacy } = casting;
    const rows = spellbookSections(legacy, names, '', 'all', 'name').flatMap(s => s.rows);
    expect(rows.find(r => r.id === 'alarm')?.level).toBeUndefined();
    expect(rows.every(r => !r.castable)).toBe(true);
  });
});


it('uses host preparation status and known metadata independently of castability', () => {
  const configured = { ...casting, classes: casting.classes.map(sc => ({ ...sc, preparedSpellIds: ['shield'] })), castable: (casting.castable ?? []).filter(s => s.spellId !== 'alarm') };
  const details = { alarm: { level: 1, ritual: true } };
  const rows = spellbookSections(configured, names, '', 'unprepared', 'level', details).flatMap(s => s.rows);
  expect(rows).toMatchObject([{ id: 'alarm', level: 1, ritual: true, castable: false, prepared: false }]);
  expect(spellbookSections(configured, names, '', 'prepared', 'level').flatMap(s => s.rows.map(r => r.id))).toEqual(['shield']);
  expect(spellbookSections(casting, names, '', 'unprepared', 'level')).toEqual([]);
});

describe('wizard preparation draft', () => {
  it('requires a complete unique selection from the spellbook and does not mutate the original', () => {
    const known = ['shield', 'alarm', 'shield'];
    const original = new Set(['shield']);
    expect(wizardPreparationLimit(known, 3)).toBe(2);
    expect(toggleWizardPreparation(known, 1, original, 'alarm')).toBe(original);
    const removed = toggleWizardPreparation(known, 1, original, 'shield');
    expect(original.has('shield')).toBe(true);
    expect(wizardPreparationSelection(known, 1, removed)).toBeUndefined();
    expect(toggleWizardPreparation(known, 1, removed, 'light')).toBe(removed);
    const selected = toggleWizardPreparation(known, 1, removed, 'alarm');
    expect(wizardPreparationSelection(known, 1, selected)).toEqual(['alarm']);
    expect(wizardPreparationSelection(known, 1, new Set(['unknown']))).toBeUndefined();
  });
  it('only offers preparation for explicit wizard class rows, not grants or cantrips', () => {
    const row = { id: 'shield', name: 'Shield', level: 1, ritual: false, concentration: false, castable: true, prepared: false };
    expect(spellPreparationClass('spell:class:wizard:1', row)).toBe('wizard');
    expect(spellPreparationClass('spell:class:wizard', row)).toBe('wizard');
    expect(spellPreparationClass('spell:grant:Feat', row)).toBeUndefined();
    expect(spellPreparationClass('spell:class:cleric:1', row)).toBeUndefined();
    expect(spellPreparationClass('spell:class:wizard:0', {...row, prepared: undefined})).toBeUndefined();
  });
});

describe('native spell presentation', () => {
  it('prefers namespaced native descriptions while retaining old host keys', () => {
    expect(spellDescription({'spell:shield': 'native', shield: 'old'}, 'shield')).toBe('native');
    expect(spellDescription({shield: 'old'}, 'shield')).toBe('old');
    expect(spellDescription(undefined, 'shield')).toBeUndefined();
  });
  it('distinguishes explicit preparation from unknown and cantrip states', () => {
    expect(spellPreparationPresentation({level: 1, prepared: true}).className).toBe('can-prepare prepared');
    expect(spellPreparationPresentation({level: 1, prepared: false}).className).toBe('can-prepare diminished');
    expect(spellPreparationPresentation({level: 1, prepared: undefined}).className).toBe('cannot-prepare');
    expect(spellPreparationPresentation({level: 0, prepared: false}).label).toBe('Truque');
    const row = { id: 'light', name: 'Light', level: 0, ritual: false, concentration: false, castable: true, prepared: false };
    expect(spellPreparationClass('spell:class:wizard:0', row)).toBeUndefined();
  });
});

describe('composable Spellbook filter choices', () => {
  const configured = {
    ...casting,
    classes: casting.classes.map(source => ({ ...source, cantrips: [], spells: ['ready', 'unready', 'nonritual', 'legacy'],
      preparedSpellIds: ['ready', 'nonritual', 'legacy'] })),
    granted: [{ spellId: 'ready', source: { name: 'Feat' } }],
    castable: [], concentration: ['legacy'],
  };
  const presentation = {
    ready: { level: 2, ritual: true, concentration: true },
    unready: { level: 2, ritual: true, concentration: true },
    nonritual: { level: 2, ritual: false, concentration: true },
    legacy: { level: 2 },
  };

  it('intersects preparation and spell properties without changing source identity', () => {
    const chosen = spellbookSections(configured, {}, '', { prepared: true, ritual: true, concentration: true }, 'name', presentation);
    expect(chosen.map(section => [section.key, section.rows.map(row => row.id)])).toEqual([['class:wizard', ['ready']]]);
    expect(spellbookSections(configured, {}, '', { prepared: false, ritual: true }, 'name', presentation)
      .flatMap(section => section.rows.map(row => row.id))).toEqual(['unready']);
  });

  it('excludes a property only when Host-projected facts explicitly say it is absent', () => {
    expect(spellbookSections(configured, {}, '', { ritual: false, concentration: true }, 'name', presentation)
      .flatMap(section => section.rows.map(row => row.id))).toEqual(['nonritual']);
    expect(spellbookSections(configured, {}, '', { concentration: false }, 'name', presentation)).toEqual([]);
  });

  it('maintains independent include/exclude choices and clears a repeated choice', () => {
    const both = toggleSpellFilter(toggleSpellFilter({}, 'ritual', true), 'concentration', false);
    expect(both).toEqual({ ritual: true, concentration: false });
    const swapped = toggleSpellFilter(both, 'ritual', false);
    expect(swapped).toEqual({ ritual: false, concentration: false });
    const unset = toggleSpellFilter(swapped, 'ritual', false);
    expect(unset).toEqual({ concentration: false });
    expect(hasSpellFilters(unset)).toBe(true);
    expect(hasSpellFilters(toggleSpellFilter(unset, 'concentration', false))).toBe(false);
  });
});

it('checks grant usage rather than assuming a slot route from the same ID in a class', () => {
  const sections = spellbookSections({ ...casting, granted: [
    { spellId: 'shield', source: { name: 'Free' }, uses: 'at_will' },
    { spellId: 'shield', source: { name: 'Slots' }, uses: 'slot' },
    { spellId: 'shield', source: { name: 'Limited' }, uses: { slots: true } },
    { spellId: 'shield', source: { name: 'Legacy' } },
  ] }, names, '', 'all', 'level');
  expect(sections.filter(s => s.key.startsWith('grant:')).map(s => [s.key, s.rows[0]?.grantUsesSlots])).toEqual([
    ['grant:Free', false], ['grant:Slots', true], ['grant:Limited', true], ['grant:Legacy', undefined],
  ]);
});

it('composes explicit timing with other filters without classifying unknown or mixed metadata', () => {
  const cast = {
    ...casting,
    classes: casting.classes.map(sc => ({ ...sc, spells: ['alarm', 'shield', 'action', 'mixed', 'unknown', 'bonus'] })),
    granted: [],
  };
  const presentation = {
    light: { castingTime: 'Action' },
    alarm: { castingTime: '0.5 hours (at night)' },
    shield: { castingTime: '1 reaction (when you are hit)' },
    action: { castingTime: '1 action' },
    mixed: { castingTime: 'Action (Overgrowth) or 8 hours (Enrichment)' },
    bonus: { castingTime: '1 bonus action (after hitting)', concentration: true },
  };
  const ids = (filters: Parameters<typeof spellbookSections>[3]) =>
    spellbookSections(cast, names, '', filters, 'name', presentation).flatMap(section => section.rows.map(row => row.id));
  expect(ids({ bonus: true, concentration: true })).toEqual(['bonus']);
  expect(ids({ reaction: true })).toEqual(['shield']);
  expect(ids({ action: true })).toEqual(['action', 'light']);
  expect(ids({ action: false })).toEqual(['alarm', 'bonus', 'shield']);
  expect(ids({ action: true, concentration: true })).toEqual(['light']);
  expect(hasSpellFilters({ bonus: false })).toBe(true);
  expect(toggleSpellFilter({ bonus: false }, 'bonus', false)).toEqual({});
});

it('uses visually distinct cantrip and preparation markers, not the casting wand', () => {
  expect(spellPreparationPresentation({ level: 0, prepared: undefined }).icon).toBe('fa-feather-pointed');
  expect(spellPreparationPresentation({ level: 1, prepared: true }).icon).toBe('fa-book');
  expect(spellPreparationPresentation({ level: 1, prepared: false }).icon).toBe('fa-book-open');
});

it('uses the druid draft controls for class rows and treats always-prepared grants as a separate source', () => {
  const druid = { ...casting.classes[0]!, classId: 'druid', preparedSpellIds: ['alarm'] };
  const data = { ...casting, classes: [druid], granted: [
    { spellId: 'shield', source: { name: 'Circle' }, alwaysPrepared: true as const },
  ] };
  const sections = spellbookSections(data, names, '', 'all', 'level');
  expect(sections[1]?.title).toBe('Circle');
  const classShield = sections[0]?.rows.find(row => row.id === 'shield')!;
  expect(classShield).toMatchObject({ castable: false, prepared: false });
  expect(spellPreparationClass('spell:class:druid', classShield)).toBe('druid');
  const prepared = spellbookSections(data, names, '', 'prepared', 'level').flatMap(section => section.rows);
  const granted = prepared.find(row => row.id === 'shield')!;
  expect(spellPreparationClass('spell:grant:Circle', granted)).toBeUndefined();
  expect(spellPreparationPresentation(granted).label).toBe('Sempre preparada');
});

it('builds a bounded plain-text spell reference from actual Host data', () => {
  const row = { name: 'Healing Word', level: 1 };
  expect(spellChatMessage(row, { castingTime: 'Bonus Action', range: '60 feet' }, 'Restores hit points.')).toBe(
    'Magia: Healing Word\n\nNível: 1º círculo\nConjuração: Bonus Action\nAlcance: 60 feet\n\nRestores hit points.',
  );
  expect(spellChatMessage(row, { chatDescription: 'Short text' }, 'Long text')).toBe('Magia: Healing Word\n\nNível: 1º círculo\n\nShort text');
  expect(spellChatMessage({name: 'Unknown', level: undefined}, undefined, undefined)).toBe('Magia: Unknown');
  const large = spellChatMessage(row, undefined, '✨'.repeat(2100));
  expect(large.endsWith('✨'.repeat(2100))).toBe(true);
  expect(large).not.toContain('undefined');
});
