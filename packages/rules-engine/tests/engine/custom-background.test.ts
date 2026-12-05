import { describe, expect, it } from 'vitest';
import { deriveSheet } from '../../src/engine/sheet';
import { CharacterSchema, type CustomBackground } from '../../src/schemas/character';
import { InventorySchema } from '../../src/schemas/inventory';
import { loadSrdCompendium } from '../../src/srd';
import dwarfFighter from '../fixtures/dwarf-fighter-5.json';

/** Antecedente próprio (SRD 5.2.1, "Creating a Background"; nota 0131). */

const compendium = loadSrdCompendium();
const SOLDIER_LIKE: CustomBackground = { name: 'Mercenário', abilityOptions: ['str', 'dex', 'con'], featId: 'savage_attacker', skills: ['athletics', 'intimidation'], toolId: 'gaming_set_dice' };

function sheetWith(custom: CustomBackground | undefined, backgroundId = custom ? 'custom' : 'soldier') {
  const character = CharacterSchema.parse({
    ...dwarfFighter.character,
    steps: dwarfFighter.character.steps.map((s) =>
      s.kind === 'background' ? { kind: 'background', backgroundId, abilityIncreases: { str: 2, con: 1 }, ...(custom ? { custom } : {}), selections: custom ? [] : s.selections } : s,
    ),
  });
  return deriveSheet({ character, inventory: InventorySchema.parse(dwarfFighter.inventory), adjustments: [], compendium });
}

describe('custom background (note 0131)', () => {
  it('grants what the SRD background would, under its own name', () => {
    const soldier = sheetWith(undefined);
    const custom = sheetWith(SOLDIER_LIKE);
    expect(custom.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(custom.backgroundId).toBe('custom');
    expect(custom.backgroundName).toBe('Mercenário');
    expect(soldier.backgroundName).toBe('Soldier');
    const totals = (sheet: ReturnType<typeof sheetWith>) => Object.fromEntries(Object.entries(sheet.abilities).map(([a, s]) => [a, s.total]));
    expect(totals(custom)).toEqual(totals(soldier));
    const trained = (sheet: ReturnType<typeof sheetWith>) => Object.entries(sheet.skills).filter(([, s]) => s.proficiency !== 'none').map(([k]) => k);
    expect(trained(custom)).toEqual(trained(soldier));
    expect(custom.proficiencies.tools.map((t) => t.id)).toEqual(soldier.proficiencies.tools.map((t) => t.id));
    expect(custom.features.map((f) => f.feature.name)).toContain('Savage Attacker');
  });

  it('refuses a feat outside the Origin category, an unknown tool and abilities it does not offer', () => {
    const sheet = sheetWith({ ...SOLDIER_LIKE, abilityOptions: ['int', 'wis', 'cha'], featId: 'grappler', toolId: 'nothing' });
    const errors = sheet.issues.filter((i) => i.severity === 'error').map((i) => i.message);
    expect(errors).toEqual(expect.arrayContaining(['Grappler não é um talento de Origem.', 'Ferramenta desconhecida: nothing.', 'Mercenário não aumenta FOR.']));
  });

  it('needs the custom id and the custom grants together', () => {
    expect(sheetWith(SOLDIER_LIKE, 'soldier').issues.map((i) => i.message)).toContain('O antecedente próprio precisa do id custom e do que ele concede.');
    expect(sheetWith(undefined, 'custom').issues.map((i) => i.message)).toContain('O antecedente próprio precisa do id custom e do que ele concede.');
  });

  it('validates its shape', () => {
    expect(CharacterSchema.shape.steps.safeParse([{ kind: 'background', backgroundId: 'custom', abilityIncreases: { str: 1, dex: 1, con: 1 }, custom: { ...SOLDIER_LIKE, skills: ['athletics', 'athletics'] }, selections: [] }]).success).toBe(false);
  });
});
