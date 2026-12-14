import { describe, expect, it } from 'vitest';
import { convertSpell } from '../../src/convert';
import spells from '../../src/srd/data/spells.json';
import blocks from '../srd/spell-blocks.json';

/**
 * O conversor de magias (nota 0148): o texto de cada magia do SRD, como o
 * importador o leu do PDF, chega ao mesmo JSON de `spells.json`, menos a
 * curadoria: a resolução, as invocações, as formas e as áreas que o
 * importador tira ou multiplica por magia. A resolução vem como sugestão e é
 * conferida à parte, contra a curada.
 */

type Json = Record<string, unknown>;

/** As áreas curadas por magia em `import_spells.py` (`NO_AREA` e `AREA_COUNT`): o tamanho de um objeto, de uma ilusão, ou mais de uma área. */
const CURATED_AREA = new Set([
  'alarm', 'creation', 'druidcraft', 'elementalism', 'fabricate', 'major_image', 'minor_illusion', 'phantasmal_force', 'programmed_illusion', 'silent_image',
  'disintegrate', 'heroes_feast', 'control_water', 'private_sanctum', 'hallucinatory_terrain', 'forcecage', 'summon_dragon', 'dragons_breath',
  'purify_food_and_drink', 'symbol', 'glyph_of_warding', 'magnificent_mansion', 'meteor_swarm', 'fire_storm',
]);
const CURATED = ['resolution', 'cantripUpgrade', 'summon', 'shape'];

function withoutCuration(s: Json): Json {
  return Object.fromEntries(Object.entries(s).filter(([k]) => !CURATED.includes(k) && !(k === 'area' && CURATED_AREA.has(String(s.id)))));
}

const sortKeys = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sortKeys)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v as Json)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, x]) => [k, sortKeys(x)]),
        )
      : v;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
/** Os campos de `a` estão em `b` com o mesmo valor (os objetos, campo a campo). */
const within = (a: unknown, b: unknown): boolean =>
  a !== null && typeof a === 'object' && !Array.isArray(a) && b !== null && typeof b === 'object' && !Array.isArray(b)
    ? Object.entries(a as Json).every(([k, v]) => within(v, (b as Json)[k]))
    : same(a, b);

/**
 * As sugestões que contradizem a curadoria, por um motivo que o texto não
 * deixa ver: o dano do Conjure Elemental é do tipo do elemento escolhido, e o
 * Holy Aura cega quem acerta o alvo (uma reação ao acerto, não uma
 * salvaguarda ao conjurar).
 */
const KNOWN_DIVERGENCES = ['conjure_elemental', 'holy_aura'];

describe('convertSpell (note 0148)', () => {
  it('reads every SRD spell to the same JSON as the importer, without the curation', () => {
    expect(blocks).toHaveLength(spells.length);
    const mismatches: string[] = [];
    for (const block of blocks) {
      const expected = spells.find((s) => s.id === block.id) as Json | undefined;
      const result = convertSpell(block.text);
      expect(result.problems, block.id).toEqual([]);
      expect(result.spell, block.id).toBeDefined();
      if (JSON.stringify(withoutCuration(result.data ?? {})) !== JSON.stringify(withoutCuration(expected ?? {}))) mismatches.push(block.id);
    }
    expect(mismatches).toEqual([]);
  });

  it('suggests the resolution the curation has, or a part of it', () => {
    let exact = 0;
    let partial = 0;
    const divergent: string[] = [];
    for (const block of blocks) {
      const expected = spells.find((s) => s.id === block.id) as Json;
      const result = convertSpell(block.text);
      const got = (result.data?.resolution ?? []) as Json[];
      const curated = (expected.resolution ?? []) as Json[];
      if (got.length === 0 || curated.length === 0) continue;
      if (same({ r: got, u: result.data?.cantripUpgrade }, { r: curated, u: expected.cantripUpgrade })) exact += 1;
      else if (got[0] && within(got[0], curated.find((p) => p.kind === got[0]?.kind))) partial += 1;
      else divergent.push(block.id);
    }
    // 178 magias têm resolução curada; o resto delas são bônus, restaurações e retornos da morte, que ficam com o mestre.
    expect(exact).toBeGreaterThanOrEqual(86);
    expect(exact + partial).toBeGreaterThanOrEqual(109);
    expect(divergent).toEqual(KNOWN_DIVERGENCES);
  });

  it('reads a homebrew spell pasted in the same format, with the suggested resolution', () => {
    const text = [
      'Frost Lance',
      'Level 2 Evocation (Sorcerer, Wizard, Artificer)',
      'Casting Time: Action Range: 60 feet Components: V, S, M (a shard of',
      'ice) Duration: Instantaneous',
      'A lance of ice streaks toward a creature within range. Make a ranged spell attack against the target. On a hit, the target takes 3d8 Cold damage and has the Restrained condition until the end of your next turn.',
      'Each creature in a 10-foot Emanation originating from the target then makes a Constitution saving throw, taking 2d6 Cold damage on a failed save or half as much damage on a successful one.',
      'Using a Higher-Level Spell Slot. The damage increases by 1d8 for each spell slot level above 2.',
    ].join('\n');
    const result = convertSpell(text);
    expect(result.problems).toEqual([]);
    expect(result.suggested).toEqual(['resolution']);
    expect(result.spell).toMatchObject({
      id: 'frost_lance',
      level: 2,
      school: 'evocation',
      castingTime: 'Action',
      range: '60 feet',
      components: { verbal: true, somatic: true, material: 'a shard of ice' },
      classes: ['sorcerer', 'wizard', 'artificer'],
      area: { shape: 'emanation', radius: 10 },
      resolution: [
        {
          kind: 'attack',
          attackKind: 'ranged',
          damage: [{ dice: '3d8', type: 'cold', perSlot: '1d8' }],
          onHitConditions: ['restrained'],
          conditionsEnd: 'caster_turn_end',
        },
      ],
    });
  });

  it('suggests a cantrip upgrade, a save with a chosen condition and a healing', () => {
    const cantrip = convertSpell(
      ['Sting', 'Evocation Cantrip (Druid)', 'Casting Time: Action Range: 30 feet Components: V Duration: Instantaneous', 'One creature you can see within range must succeed on a Dexterity saving throw or take 1d6 Poison damage.', 'Cantrip Upgrade. The damage increases by 1d6 when you reach levels 5 (2d6), 11 (3d6), and 17 (4d6).'].join('\n'),
    );
    expect(cantrip.suggested).toEqual(['cantripUpgrade', 'resolution']);
    expect(cantrip.spell).toMatchObject({ level: 0, cantripUpgrade: 'damage', resolution: [{ kind: 'save', ability: 'dex', onSuccess: 'none', damage: [{ dice: '1d6', type: 'poison' }] }] });

    const curse = convertSpell(
      [
        'Dread Gaze',
        'Level 1 Enchantment (Warlock)',
        'Casting Time: Action Range: 30 feet Components: V, S Duration: Concentration, up to 1 minute',
        'One creature you can see within range must succeed on a Wisdom saving throw or have the Frightened or Stunned condition (your choice) for the duration. At the end of each of its turns, the target repeats the save, ending the spell on itself on a success.',
        'Using a Higher-Level Spell Slot. You can target one additional creature for each spell slot level above 1.',
      ].join('\n'),
    );
    expect(curse.spell).toMatchObject({
      concentration: true,
      resolution: [{ kind: 'save', ability: 'wis', onFailConditions: ['frightened', 'stunned'], conditionChoice: true, conditionsEnd: 'spell', repeat: { at: 'turn_end' }, count: { base: 1, perSlot: 1 } }],
    });

    const heal = convertSpell(
      ['Mending Light', 'Level 1 Abjuration (Cleric) ', 'Casting Time: Bonus Action Range: 60 feet Components: V Duration: Instantaneous', 'Up to three creatures of your choice that you can see within range regain Hit Points equal to 1d6 plus your spellcasting ability modifier.', 'Using a Higher-Level Spell Slot. The healing increases by 1d6 for each spell slot level above 1.'].join('\n'),
    );
    expect(heal.spell?.resolution).toEqual([{ kind: 'heal', healing: { dice: '1d6', perSlot: '1d6', addModifier: true }, count: { base: 3 }, endConditions: [] }]);
  });

  it('suggests self teleportation independently of spell name, but not ambiguous variants',()=>{
    const text=(description:string,duration='Instantaneous')=>['Shadow Skip','Level 1 Conjuration (Wizard)','Casting Time: Bonus Action Range: Self Components: V Duration: '+duration,description].join('\n');
    const parsed=convertSpell(text('You teleport up to 45 feet to an unoccupied space that you can see.'));
    expect(parsed.suggested).toEqual(['resolution']);
    expect(parsed.spell?.resolution).toEqual([{kind:'teleport',subject:'self',distanceFeet:45,requiresSight:true,requiresUnoccupiedSpace:true}]);
    expect(convertSpell(text('You teleport up to 15 feet to an unoccupied space.')).spell?.resolution[0]).toMatchObject({requiresSight:false});
    expect(convertSpell(text('You and one willing creature teleport up to 45 feet to an unoccupied space that you can see.')).spell?.resolution).toEqual([]);
    expect(convertSpell(text('You teleport up to 45 feet to an unoccupied space that you can see.','Concentration, up to 1 minute')).spell?.resolution).toEqual([]);
  });

  it('leaves the text alone when it has no roll to suggest', () => {
    const result = convertSpell(['Quiet Room', 'Level 1 Abjuration (Wizard)', 'Casting Time: 1 minute or Ritual Range: Touch Components: S Duration: 1 hour', 'You touch a door. For the duration, sound does not pass through it.'].join('\n'));
    expect(result.problems).toEqual([]);
    expect(result.suggested).toEqual([]);
    expect(result.spell).toMatchObject({ ritual: true, castingTime: '1 minute', resolution: [], components: { verbal: false, somatic: true } });
  });

  it('says what it could not read', () => {
    expect(convertSpell('Just some text').problems[0]).toContain('círculo, a escola e as classes');
    expect(convertSpell(['Odd', 'Level 1 Evocation (Wizard)', 'Range: 30 feet'].join('\n')).problems[0]).toContain('campos não reconhecidos');
    expect(convertSpell(['Odd', 'Level 1 Evocation (Wizard)', 'Casting Time: Action Range: 30 feet Components: X Duration: Instantaneous', 'Text.'].join('\n')).problems[0]).toContain('componentes não reconhecidos');
  });
});
