import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from '../../src';
import { type ConvertLookups, convertMonster } from '../../src/convert';
import monsters from '../../src/srd/data/monsters.json';
import blocks from '../srd/monster-blocks.json';

/**
 * O conversor de monstros (nota 0148): o texto de cada bloco do SRD, como o
 * importador o leu do PDF, chega ao mesmo JSON de `monsters.json`, menos a
 * curadoria presa a um monstro (Shape-Shift, invocações, troca de bloco).
 */

const compendium = loadSrdCompendium();
const spells = new Map(compendium.spells.map((s) => [s.name.toLowerCase(), s.id]));
const items = new Map(compendium.items.filter((i) => i.kind !== 'magic_item').map((i) => [i.name.toLowerCase(), i.id]));
// "Wand" no bloco é a forma de foco arcano.
items.set('wand', 'arcane_focus_wand');
const lookups: ConvertLookups = { spellId: (name) => spells.get(name.toLowerCase()), itemId: (name) => items.get(name.toLowerCase()) };

/** Os erros do próprio SRD 5.2.1 (os do importador): ficam como publicados. */
const KNOWN_ERRATA = new Set([
  'Archmage: XP 8000 não é o da tabela de ND (8400)',
  'Gray Ooze: iniciativa -2 (13): o valor entre parênteses não é 10 + bônus',
  'Invisible Stalker: iniciativa +7 (22): o valor entre parênteses não é 10 + bônus',
  'Shambling Mound: perícia Stealth +3 não é modificador + proficiência (ou especialização)',
  'Giant Frog: perícia Stealth +4 não é modificador + proficiência (ou especialização)',
  'Young White Dragon: salvaguarda de Int sem sinal: -2 2',
]);
const UNMODELED = new Set([
  'Half-Dragon|Resistances: Damage type chosen for the Draconic Origin trait below',
  'Rakshasa|Vulnerabilities: Piercing damage from weapons wielded by creatures under the effect of a Bless spell',
]);

type Json = Record<string, unknown>;
/** Sem a curadoria presa a um monstro: a troca de bloco, as invocações, o Split e o Shape-Shift. */
function withoutPerMonster(c: Json): Json {
  const strip = (list: unknown, keys: string[]): unknown => (Array.isArray(list) ? list.map((x: Json) => Object.fromEntries(Object.entries(x).filter(([k]) => !keys.includes(k)))) : list);
  return { ...c, ...(c.traits ? { traits: strip(c.traits, ['becomes']) } : {}), actions: strip(c.actions, ['summon', 'split', 'shapeShift']) };
}

describe('convertMonster (note 0148)', () => {
  it('reads every SRD block to the same JSON as the importer', () => {
    expect(blocks).toHaveLength(monsters.length);
    const errata: string[] = [];
    const mismatches: string[] = [];
    for (const block of blocks) {
      const expected = monsters.find((m) => m.id === block.id) as Json | undefined;
      const result = convertMonster(block.text, lookups, { knownErrata: KNOWN_ERRATA, unmodeled: UNMODELED });
      errata.push(...result.errata);
      expect(result.problems, block.id).toEqual([]);
      expect(result.creature, block.id).toBeDefined();
      if (JSON.stringify(withoutPerMonster(result.data ?? {})) !== JSON.stringify(withoutPerMonster(expected ?? {}))) mismatches.push(block.id);
    }
    expect(mismatches).toEqual([]);
    expect(new Set(errata)).toEqual(KNOWN_ERRATA);
  });

  it('reads a homebrew block pasted in the same format, and suggests the known trait effects', () => {
    const text = [
      'Ember Hound',
      'Medium Elemental, Neutral',
      'AC 14 Initiative +3 (13) HP 33 (6d8 + 6) Speed 40 ft.',
      'Str 14 +2 +2 Dex 16 +3 +3 Con 12 +1 +1',
      'Int 5 -3 -3 Wis 12 +1 +1 Cha 6 -2 -2',
      'Skills Perception +3 Immunities Fire Senses Darkvision 60 ft.; Passive Perception 13 Languages None CR 2 (XP 450; PB +2)',
      'Traits',
      "Pack Tactics. The hound has Advantage on an attack roll against a creature if at least one of the hound's allies is within 5 feet of the creature and the ally doesn't have the Incapacitated condition.",
      'Actions',
      'Bite. Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Piercing damage plus 3 (1d6) Fire damage.',
      'Cinder Breath (Recharge 5-6). Dexterity Saving Throw: DC 12, each creature in a 15-foot Cone. Failure: 14 (4d6) Fire damage. Success: Half damage.',
    ].join('\n');
    const result = convertMonster(text, lookups);
    expect(result.problems).toEqual([]);
    expect(result.creature).toMatchObject({
      id: 'ember_hound',
      type: 'elemental',
      ac: 14,
      hp: { average: 33, formula: '6d8+6' },
      cr: 2,
      xp: 450,
      traits: [{ name: 'Pack Tactics', effects: [{ type: 'advantage', target: 'attack.all', when: { allyNearTarget: true } }] }],
      actions: [
        { id: 'bite', kind: 'attack', toHit: 5, reach: 5, damage: [{ dice: '1d8+3', type: 'piercing' }, { dice: '1d6', type: 'fire' }] },
        { id: 'cinder_breath', kind: 'save', ability: 'dex', dc: 12, limit: { recharge: 5 }, onSuccess: 'half', area: { shape: 'cone', length: 15 } },
      ],
    });
  });

  it('says what it could not read', () => {
    expect(convertMonster('Just some text', lookups).problems[0]).toContain('tamanho, do tipo');
    const wrong = convertMonster(['Odd Beast', 'Small Beast, Unaligned', 'AC 12 Initiative +1 (11) HP 10 (3d6) Speed 30 ft.', 'Str 10 +0 +0 Dex 12 +1 +1 Con 10 +0 +0', 'Int 2 -4 -4 Wis 10 +0 +0 Cha 4 -3 -3', 'Senses Passive Perception 10 Languages None CR 1/4 (XP 50; PB +2)', 'Actions', 'Claw. Melee Attack Roll: +3, reach 5 ft. Hit: 9 (1d4 + 1) Slashing damage.'].join('\n'), lookups);
    // 3d6 dá 10; o dano médio do Claw não bate.
    expect(wrong.problems).toEqual(['Odd Beast / Claw: dano médio 9 não bate com 1d4+1']);
    expect(wrong.creature?.cr).toBe(0.25);
  });
});
