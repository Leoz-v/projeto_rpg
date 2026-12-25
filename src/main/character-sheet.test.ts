import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import type { SessionCharacter } from '../shared/protocol';
import { characterSheet, creationOptions, presentItemIdentification } from './character-sheet';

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

describe('characterSheet', () => {
  it('keeps the sheet of an unchanged record, per compendium, and derives a new record again', () => {
    const record = draft();
    const view = characterSheet(record, compendium);
    expect(characterSheet(record, compendium)).toBe(view);
    expect(characterSheet(record, { ...compendium })).not.toBe(view);
    const changed = draft({ baseScores: { method: 'standard_array', scores: { str: 8, dex: 13, con: 14, int: 15, wis: 12, cha: 10 } } });
    expect(characterSheet({ ...record, baseScores: changed.baseScores }, compendium).sheet?.abilities.str.total).toBe(8);
    // Um teste de ferramenta pedido na hora não troca a ficha guardada.
    expect(characterSheet(record, compendium, { kind: 'tool', toolId: 'thieves_tools', ability: 'dex' })).not.toBe(view);
    expect(characterSheet(record, compendium)).toBe(view);
  });

  it('has no sheet until the ability scores are set', () => {
    expect(characterSheet(draft({ baseScores: null }), compendium)).toEqual({ sheet: null, names: {}, details: {} });
  });

  it('derives a draft and points at what is missing', () => {
    const { sheet } = characterSheet(draft(), compendium);
    expect(sheet?.abilities.str.total).toBe(15);
    expect(sheet?.complete).toBe(false);
    expect(sheet?.issues.some((i) => i.code === 'missing_step')).toBe(true);
  });

  it('names the compendium entries the sheet cites', () => {
    const { sheet, names } = characterSheet(
      draft({ steps: [{ kind: 'species', speciesId: 'dwarf', selections: [] }, { kind: 'class_level', classId: 'fighter', selections: [] }] }),
      compendium,
    );
    expect(sheet?.level).toBe(1);
    expect(names).toMatchObject({ dwarf: 'Dwarf', fighter: 'Fighter' });
  });

  it('publishes descriptions of known spells after the choice is resolved', () => {
    const { sheet, details, spellDetails } = characterSheet(draft({ steps: [{
      kind: 'class_level', classId: 'wizard',
      selections: [{ source: { kind: 'class', id: 'wizard' }, choiceId: 'cantrips', picks: ['fire_bolt', 'light', 'mage_hand'] }],
    }] }), compendium);
    expect(sheet?.spellcasting.classes[0]?.cantrips).toContain('fire_bolt');
    expect(spellDetails?.fire_bolt).toMatchObject({ level: 0, school: 'evocation', ritual: false });
    expect(spellDetails?.fire_bolt?.classNames).toContain('Wizard');
    expect(details['fire_bolt']).toMatch(/^Truque · evocation/);
  });

  it('projects the real Entangle body, duration, area and save into the read-only item view', () => {
    const { spellDetails } = characterSheet(draft({ steps: [{
      kind: 'class_level', classId: 'druid', selections: [],
    }] }), compendium);
    const spell = compendium.spells.find(entry => entry.id === 'entangle');
    if (!spell) throw new Error('Entangle ausente do compêndio de teste');
    expect(spellDetails?.entangle).toMatchObject({
      body: spell.description, duration: spell.duration, target: 'Cubo de 20 ft', components: 'V, S',
      resolutions: [{ kind: 'save', saveAbility: 'str' }],
    });
  });

  it('names and describes the candidates of pending choices', () => {
    const { sheet, names, details } = characterSheet(draft({ steps: [{ kind: 'class_level', classId: 'wizard', selections: [] }] }), compendium);
    const cantrips = sheet?.pending.find((p) => p.choiceId === 'cantrips');
    expect(cantrips?.candidates).toContain('fire_bolt');
    expect(names['fire_bolt']).toBe('Fire Bolt');
    expect(details['fire_bolt']).toMatch(/^Truque · evocation/);
  });
});

describe('characterSheet inventory', () => {
  it('publishes compendium metadata for each inventory instance without sharing identity', () => {
    const result = characterSheet(draft({ inventory: {
      currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
      items: [
        { instanceId: 'first', itemId: 'chain_mail', quantity: 1, equipped: true, attuned: false },
        { instanceId: 'second', itemId: 'chain_mail', quantity: 2, equipped: false, attuned: false },
        { instanceId: 'missing', itemId: 'unknown_item', quantity: 1, equipped: false, attuned: false },
      ],
    } }), compendium);
    expect(result.inventoryDetails?.first?.definition).toMatchObject({ id: 'chain_mail', kind: 'armor' });
    expect(result.inventoryDetails?.second?.definition.id).toBe('chain_mail');
    expect(result.inventoryDetails?.missing).toBeUndefined();
  });

  it('projects only the unidentified item appearance and keeps the authoritative sheet unchanged', () => {
    const record = draft({ inventory: { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [
      { instanceId: 'hidden', itemId: 'ring_of_protection', quantity: 1, equipped: false, attuned: false,
        identification: { identified: false, name: 'Anel estranho', description: 'Metal escuro.' } },
      { instanceId: 'known', itemId: 'ring_of_protection', quantity: 1, equipped: false, attuned: false },
    ] } });
    const full = characterSheet(record, compendium);
    const visible = presentItemIdentification(full, record);
    expect(visible.sheet?.inventory[0]).toMatchObject({ name: 'Anel estranho', unidentifiedDescription: 'Metal escuro.', quantity: 1 });
    expect(visible.inventoryDetails?.hidden).toBeUndefined();
    expect(visible.inventoryDetails?.known).toBeDefined();
    expect(full.inventoryDetails?.hidden).toBeDefined();
    expect(visible.sheet?.ac).toEqual(full.sheet?.ac);
  });

  it('keeps appearance independent of the shared item and conceals it before identification', () => {
    const appearance = { name: 'Espada da alvorada', description: '**Inscrição**', artwork: 'a'.repeat(64) };
    const record = draft({ inventory: { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [
      { instanceId: 'custom', itemId: 'longsword', quantity: 1, equipped: true, attuned: false, appearance },
      { instanceId: 'ordinary', itemId: 'longsword', quantity: 1, equipped: false, attuned: false },
    ] } });
    const full = characterSheet(record, compendium);
    expect(full.sheet?.inventory.map(item => item.name)).toEqual(['Espada da alvorada', 'Longsword']);
    expect(full.sheet?.attacks.find(item => item.instanceId === 'custom')?.name).toBe(appearance.name);
    expect(full.inventoryDetails?.custom).toMatchObject({ definition: { id: 'longsword', name: 'Longsword' }, image: 'vtt-asset://' + appearance.artwork, copyDescription: appearance.description });
    expect(full.inventoryDetails?.ordinary?.copyDescription).toBeUndefined();
    const hidden = structuredClone(record);
    const hiddenEntry = hidden.inventory.items[0];
    if (!hiddenEntry) throw new Error('Missing hidden copy');
    hiddenEntry.identification = { identified: false, name: 'Lâmina', description: 'Metal' };
    const projected = presentItemIdentification(characterSheet(hidden, compendium), hidden);
    expect(projected.sheet?.inventory[0]?.name).toBe('Lâmina');
    expect(projected.inventoryDetails?.custom).toBeUndefined();
    expect(projected.sheet?.attacks.find(item => item.instanceId === 'custom')?.name).toBe('Lâmina');
  });

  it('uses the character inventory' , () => {
    const { sheet } = characterSheet(
      draft({ inventory: { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [{ instanceId: 'mail', itemId: 'chain_mail', quantity: 1, equipped: true, attuned: false }] } }),
      compendium,
    );
    expect(sheet?.inventory.map((l) => l.name)).toEqual(['Chain Mail']);
    expect(sheet?.ac.total).toBe(16);
  });
});

describe('characterSheet adjustments', () => {
  it('applies the GM adjustments on top of the sheet, named in the breakdown', () => {
    const { sheet } = characterSheet(draft({ adjustments: [{ id: randomUUID(), name: 'Bênção do Templo', effects: [{ type: 'flat_bonus', target: 'ac', value: 2 }] }] }), compendium);
    expect(sheet?.ac.total).toBe(13);
    expect(sheet?.ac.parts.some((p) => p.label.includes('Bênção do Templo') || p.source?.name === 'Bênção do Templo')).toBe(true);
  });
});

describe('creationOptions', () => {
  it('lists species, backgrounds and classes with what they offer', () => {
    const options = creationOptions(compendium);
    expect(options.species.find((s) => s.id === 'human')?.sizes).toEqual(['medium', 'small']);
    expect(options.backgrounds.find((b) => b.id === 'soldier')).toMatchObject({ abilityOptions: ['str', 'dex', 'con'], traits: ['Talento: Savage Attacker'] });
    expect(options.classes.find((c) => c.id === 'fighter')).toMatchObject({ hitDie: 10, primaryAbilities: ['str', 'dex'] });
    expect(options.classes).toHaveLength(12);
  });
});


describe('characterSheet progression sources', () => {
  it('publishes only owned sources and distinguishes future levels from the current level', () => {
    const result = characterSheet(draft({ steps: [
      { kind: 'species', speciesId: 'dwarf', selections: [] },
      { kind: 'class_level', classId: 'fighter', selections: [] },
    ] }), compendium);
    expect(result.progressionSources?.map(source => [source.kind, source.id])).toEqual([['class', 'fighter'], ['species', 'dwarf']]);
    const fighter = result.progressionSources?.find(source => source.kind === 'class');
    expect(fighter?.level).toBe(1);
    expect(fighter?.advancements.some(row => row.level > 1)).toBe(true);
    expect(fighter?.advancements.some(row => row.type === 'choice')).toBe(true);
    expect(fighter?.advancements.find(row => row.choiceId === 'skills')).toMatchObject({ level: 1, type: 'choice' });
    expect(fighter?.advancements.find(row => row.choiceId === 'subclass')).toMatchObject({ level: 3, type: 'choice' });
    expect(fighter?.advancements.filter(row => row.type !== 'choice').every(row => row.choiceId === undefined)).toBe(true);
    expect(new Set(fighter?.advancements.map(row => row.id)).size).toBe(fighter?.advancements.length);
    expect(result.progressionSources?.some(source => source.id === 'wizard')).toBe(false);
  });
  it('uses class level rather than character level and distinguishes starting from multiclass grants', () => {
    const result = characterSheet(draft({ baseScores: { method: 'standard_array', scores: { str: 15, dex: 13, con: 12, int: 14, wis: 10, cha: 8 } }, steps: [
      { kind: 'class_level', classId: 'fighter', selections: [] },
      { kind: 'class_level', classId: 'wizard', selections: [] },
    ] }), compendium);
    const fighter = result.progressionSources?.find(source => source.id === 'fighter');
    const wizard = result.progressionSources?.find(source => source.id === 'wizard');
    expect(fighter?.level).toBe(1);
    expect(wizard?.level).toBe(1);
    const definition = compendium.classes.find(source => source.id === 'wizard');
    expect(wizard?.advancements.filter(row => row.id.startsWith('initial:')).length).toBe(definition?.multiclassGrants.length);
  });
});
