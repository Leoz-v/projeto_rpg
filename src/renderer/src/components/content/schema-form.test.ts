import { loadSrdCompendium } from 'rules-engine';
import { SpeciesSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import {
  AFFLICTION_EDITOR, BACKGROUND_EDITOR, CLASS_EDITOR, CONTENT_EDITORS, CREATURE_EDITOR, FEAT_EDITOR, HAZARD_EDITOR, SPECIES_EDITOR, SPELL_EDITOR,
  SUBCLASS_EDITOR, TRAP_EDITOR,
} from './content-kinds';
import { EMPTY_REFS, referenceChoice, withReferences } from './references';
import { fieldLabel, valueLabel } from './labels';
import { itemSummary } from './SchemaForm';
import {
  defaultFor, discriminatorOf, issuesByPath, isObject, itemsOf, type JsonSchema, type JsonValue, resolve, switchVariant,
  variantIndex, variantKey, variantsOf,
} from './schema-form';

/** Formulário gerado do schema (nota 0234). */

const root = SPECIES_EDITOR.jsonSchema();
const levels = resolve(root.properties?.levels ?? {}, root);
const grant = resolve(itemsOf(resolve(itemsOf(levels) ?? {}, root).properties?.grants ?? {}) ?? {}, root);
const grants = variantsOf(grant, root);

describe('schema form logic', () => {
  it('follows $defs references and finds the discriminator of a union', () => {
    expect(levels.type).toBe('array');
    expect(discriminatorOf(grants)).toBe('kind');
    expect(grants.map((v, i) => variantKey(v, 'kind', i))).toEqual(['effect', 'feature', 'feat', 'choice', 'ability_increase', 'equipment']);
  });

  it('picks the variant of every grant of every SRD species', () => {
    for (const species of loadSrdCompendium().species) {
      for (const level of species.levels) {
        for (const value of level.grants) {
          const variant = grants[variantIndex(grants, 'kind', value)];
          expect(variant?.properties?.kind?.const, `${species.id}: ${value.kind}`).toBe(value.kind);
        }
      }
    }
  });

  it('matches union variants without a discriminator by their required key (predicates)', () => {
    const effect = resolve(grants[0]?.properties?.effect ?? {}, root);
    const flat = variantsOf(effect, root).find(v => v.properties?.type?.const === 'flat_bonus');
    const when = resolve(flat?.properties?.when ?? {}, root);
    const predicates = variantsOf(when, root);
    expect(discriminatorOf(predicates)).toBeUndefined();
    const index = variantIndex(predicates, undefined, { wieldingShield: true });
    expect(predicates[index]?.required).toEqual(['wieldingShield']);
    expect(variantKey(predicates[index] ?? {}, undefined, index)).toBe('wieldingShield');
  });

  it('builds starting values with only the required fields', () => {
    expect(defaultFor(grants[4] ?? {}, root)).toEqual({ kind: 'ability_increase', ability: 'str', amount: 1, max: 1 });
    const feature = defaultFor(grants[1] ?? {}, root);
    expect(feature).toMatchObject({ kind: 'feature', feature: { id: '', name: '', description: '' } });
    expect(defaultFor({ type: 'integer', exclusiveMinimum: 0, multipleOf: 5 }, root)).toBe(5);
    expect(defaultFor({ anyOf: [{ type: 'string' }, { type: 'null' }] }, root)).toBeNull();
  });

  it('keeps shared fields when switching variants', () => {
    const effect = resolve(grants[0]?.properties?.effect ?? {}, root);
    const variants = variantsOf(effect, root);
    const resistance = variants.find(v => v.properties?.type?.const === 'resistance');
    const immunity = variants.find(v => v.properties?.type?.const === 'immunity');
    if (!resistance || !immunity) throw new Error('variants missing');
    const switched = switchVariant({ type: 'resistance', damageType: 'fire' }, immunity, root);
    expect(isObject(switched) && switched.type).toBe('immunity');
    expect(isObject(switched) && switched.damageType).toBe('fire');
  });

  it('groups validation issues by field path', () => {
    const map = issuesByPath([{ path: ['levels', 0, 'level'], message: 'a' }, { path: ['levels', 0, 'level'], message: 'b' }, { path: [], message: 'c' }]);
    expect(map.get('levels.0.level')).toEqual(['a', 'b']);
    expect(map.get('')).toEqual(['c']);
  });
});

describe('species editor', () => {
  it('starts from a valid blank species and from any SRD species', () => {
    expect(SPECIES_EDITOR.validate(SPECIES_EDITOR.blank('homebrew_test', 'Teste')).ok).toBe(true);
    for (const species of loadSrdCompendium().species) {
      const copy = { ...species, id: 'homebrew_copy', name: species.name } as unknown as JsonValue;
      expect(SPECIES_EDITOR.validate(copy).ok, species.id).toBe(true);
    }
  });

  it('reports invalid fields with their path', () => {
    const result = SPECIES_EDITOR.validate({ id: 'homebrew_test', name: 'Teste', sizes: [], speed: 7, levels: [] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const paths = result.issues.map(issue => issue.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['sizes', 'speed']));
  });

  it('projects the species onto the read-only Tidy sheet', () => {
    const dwarf = loadSrdCompendium().species.find(s => s.id === 'dwarf');
    const sheet = SPECIES_EDITOR.project?.({ ...dwarf, id: 'homebrew_dwarf' } as unknown as JsonValue);
    expect(sheet).toMatchObject({ id: 'homebrew_dwarf', subtype: 'species', details: { creatureType: 'Humanoide', size: 'Médio', speed: 30, darkvision: 120 } });
    expect(SpeciesSchema.safeParse({ ...dwarf, id: 'homebrew_dwarf' }).success).toBe(true);
  });

  it('labels fields and values in Portuguese, with a readable fallback', () => {
    expect(fieldLabel('creatureType')).toBe('Tipo de criatura');
    expect(valueLabel('ability_increase')).toBe('Aumento de atributo');
    expect(valueLabel('damage_twice')).toBe('Dano em dobro');
    expect(valueLabel('future_rule')).toBe('future rule');
    expect(itemSummary({ kind: 'feature', feature: { name: 'Visão' } }, 0)).toBe('Característica: Visão');
    expect(itemSummary({ level: 3, grants: [] }, 0)).toBe('Nível 3');
  });
});

/** Toda variante de concessão produz um valor inicial com o próprio tipo. */
describe('grant variants', () => {
  it('starts every grant variant with its kind set', () => {
    for (const variant of grants) {
      const value = defaultFor(variant, root);
      expect(isObject(value) && value.kind).toBe(variant.properties?.kind?.const);
    }
  });
});

describe('background and feat editors (note 0235)', () => {
  const compendium = loadSrdCompendium();

  it('starts tuples with every position and records empty', () => {
    const background = BACKGROUND_EDITOR.jsonSchema();
    expect(defaultFor(background.properties?.abilityOptions ?? {}, background)).toEqual(['str', 'str', 'str']);
    const feat = FEAT_EDITOR.jsonSchema();
    const prerequisite = resolve(feat.properties?.prerequisite ?? {}, feat);
    expect(defaultFor(prerequisite.properties?.anyAbilityAtLeast ?? {}, feat)).toEqual({});
  });

  it('accepts blank entries and copies of every SRD background and feat', () => {
    expect(BACKGROUND_EDITOR.validate(BACKGROUND_EDITOR.blank('homebrew_bg', 'Teste')).ok).toBe(true);
    expect(FEAT_EDITOR.validate(FEAT_EDITOR.blank('homebrew_feat', 'Teste')).ok).toBe(true);
    for (const background of compendium.backgrounds) {
      expect(BACKGROUND_EDITOR.validate({ ...background, id: 'homebrew_copy' } as unknown as JsonValue).ok, background.id).toBe(true);
    }
    for (const feat of compendium.feats) {
      expect(FEAT_EDITOR.validate({ ...feat, id: 'homebrew_copy' } as unknown as JsonValue).ok, feat.id).toBe(true);
    }
  });

  it('rejects repeated abilities in a background', () => {
    const result = BACKGROUND_EDITOR.validate({ ...BACKGROUND_EDITOR.blank('homebrew_bg', 'Teste') as object, abilityOptions: ['str', 'str', 'dex'] });
    expect(result.ok).toBe(false);
  });

  it('projects backgrounds and feats onto the read-only Tidy sheet', () => {
    const acolyte = compendium.backgrounds.find(b => b.id === 'acolyte');
    expect(BACKGROUND_EDITOR.project?.({ ...acolyte, id: 'homebrew_acolyte' } as unknown as JsonValue)).toMatchObject({
      subtype: 'background', details: { abilityScores: 'Inteligência, Sabedoria, Carisma', originFeat: 'magic initiate cleric', skills: 'Intuição, Religião' },
    });
    const asi = compendium.feats.find(f => f.id === 'ability_score_improvement');
    expect(FEAT_EDITOR.project?.({ ...asi, id: 'homebrew_asi' } as unknown as JsonValue)).toMatchObject({
      subtype: 'feat', details: { featType: 'general', prerequisites: 'Nível 4+', repeatable: true },
    });
  });
});

describe('class editor (note 0237)', () => {
  const compendium = loadSrdCompendium();

  it('accepts a blank class and copies of every SRD class', () => {
    expect(CLASS_EDITOR.validate(CLASS_EDITOR.blank('homebrew_class', 'Teste')).ok).toBe(true);
    for (const cls of compendium.classes) {
      expect(CLASS_EDITOR.validate({ ...cls, id: 'homebrew_copy' } as unknown as JsonValue).ok, cls.id).toBe(true);
    }
  });

  it('describes the hit die as fixed values and the prepared spells as twenty numbers', () => {
    const schema = CLASS_EDITOR.jsonSchema();
    const hitDie = resolve(schema.properties?.hitDie ?? {}, schema);
    const variants = variantsOf(hitDie, schema);
    expect(variants.map((v, i) => variantKey(v, discriminatorOf(variants), i))).toEqual(['6', '8', '10', '12']);
    const spellcasting = resolve(schema.properties?.spellcasting ?? {}, schema);
    const prepared = resolve(spellcasting.properties?.preparedSpells ?? {}, schema);
    expect(prepared).toMatchObject({ type: 'array', minItems: 20, maxItems: 20 });
    expect(defaultFor(spellcasting, schema)).toMatchObject({ progression: 'full', preparedSpells: Array.from({ length: 20 }, () => 0) });
  });

  it('projects the class onto the read-only Tidy sheet', () => {
    const paladin = compendium.classes.find(c => c.id === 'paladin');
    expect(CLASS_EDITOR.project?.({ ...paladin, id: 'homebrew_paladin' } as unknown as JsonValue)).toMatchObject({
      subtype: 'class', details: { hitDie: 'd10', primaryAbility: 'Força e Carisma', spellcastingProgression: 'half', spellcastingAbility: 'Carisma' },
    });
    const fighter = compendium.classes.find(c => c.id === 'fighter');
    expect(CLASS_EDITOR.project?.({ ...fighter, id: 'homebrew_fighter' } as unknown as JsonValue)).toMatchObject({
      details: { spellcastingProgression: 'none' },
    });
  });
});

describe('subclass editor (note 0238)', () => {
  const compendium = loadSrdCompendium();
  const refs = { ...EMPTY_REFS, classes: [{ id: 'fighter', name: 'Fighter' }, { id: 'homebrew_warrior', name: 'Guerreiro', draft: true }] };

  it('accepts a blank subclass and copies of every SRD subclass', () => {
    expect(SUBCLASS_EDITOR.validate(SUBCLASS_EDITOR.blank('homebrew_sub', 'Teste')).ok).toBe(true);
    for (const sub of compendium.subclasses) {
      expect(SUBCLASS_EDITOR.validate({ ...sub, id: 'homebrew_copy' } as unknown as JsonValue).ok, sub.id).toBe(true);
    }
  });

  it('offers the class as a list with names, drafts marked', () => {
    const choice = referenceChoice(refs.classes);
    expect(choice.oneOf?.map(v => [v.const, v.title])).toEqual([['fighter', 'Fighter'], ['homebrew_warrior', 'Guerreiro (rascunho)']]);
    const variants = variantsOf(choice, choice);
    expect(variantIndex(variants, discriminatorOf(variants), 'homebrew_warrior')).toBe(1);
    const form = withReferences(SUBCLASS_EDITOR.jsonSchema(), refs);
    expect(form.properties?.classId?.oneOf).toHaveLength(2);
  });

  it('projects the subclass with the name of its class', () => {
    const champion = compendium.subclasses.find(s => s.id === 'champion');
    expect(SUBCLASS_EDITOR.project?.({ ...champion, id: 'homebrew_champion' } as unknown as JsonValue, refs)).toMatchObject({
      subtype: 'subclass', details: { classIdentifier: 'Fighter' },
    });
  });
});

describe('references with names (note 0239)', () => {
  const refs = {
    classes: [{ id: 'wizard', name: 'Wizard' }], spells: [{ id: 'fireball', name: 'Fireball' }],
    feats: [{ id: 'alert', name: 'Alert' }], creatures: [{ id: 'wolf', name: 'Wolf' }], items: [{ id: 'longsword', name: 'Longsword' }],
    species: [{ id: 'gnome', name: 'Gnome' }],
  };
  /** Todos os nós de um schema, com o nome da propriedade que os contém. */
  const nodes = (node: JsonSchema, key = ''): [string, JsonSchema][] => [[key, node],
    ...Object.entries(node.properties ?? {}).flatMap(([k, child]) => nodes(child, k)),
    ...(typeof node.items === 'object' ? nodes(node.items, key) : []),
    ...[...(node.oneOf ?? []), ...(node.anyOf ?? []), ...(node.prefixItems ?? [])].flatMap(child => nodes(child, key)),
    ...Object.values(node.$defs ?? {}).flatMap(child => nodes(child))];

  it('turns every reference field of every kind into a named list, at any depth', () => {
    for (const editor of CONTENT_EDITORS) {
      const form = withReferences(editor.jsonSchema(), refs);
      const plain = nodes(form).filter(([key, node]) => ['classId', 'spellId', 'featId', 'monsterId', 'itemId'].includes(key) && node.type === 'string' && !node.oneOf);
      expect(plain.map(([key]) => key), editor.kind).toEqual([]);
    }
    const spell = withReferences(SPELL_EDITOR.jsonSchema(), refs);
    const classes = spell.properties?.classes;
    expect(typeof classes?.items === 'object' && classes.items.oneOf?.[0]).toEqual({ const: 'wizard', title: 'Wizard' });
  });

  it('keeps plain text while the lists are still loading', () => {
    const form = withReferences(SUBCLASS_EDITOR.jsonSchema(), EMPTY_REFS);
    expect(form.properties?.classId).toMatchObject({ type: 'string' });
    expect(form.properties?.classId?.oneOf).toBeUndefined();
  });
});

describe('spell editor (note 0239)', () => {
  const compendium = loadSrdCompendium();

  it('accepts a blank spell and copies of every SRD spell', () => {
    expect(SPELL_EDITOR.validate(SPELL_EDITOR.blank('homebrew_spell', 'Teste')).ok).toBe(true);
    for (const spell of compendium.spells) {
      expect(SPELL_EDITOR.validate({ ...spell, id: 'homebrew_copy' } as unknown as JsonValue).ok, spell.id).toBe(true);
    }
  });

  it('projects the spell onto the read-only Tidy sheet', () => {
    const fireball = compendium.spells.find(s => s.id === 'fireball');
    expect(SPELL_EDITOR.project?.({ ...fireball, id: 'homebrew_fireball' } as unknown as JsonValue)).toMatchObject({
      subtype: 'spell', details: { level: 3, school: 'evo', castingTime: 'Action', range: '150 feet', components: 'V, S, M', concentration: false },
    });
  });
});

describe('creature editor (note 0240)', () => {
  it('accepts a blank creature and copies of every SRD creature', () => {
    expect(CREATURE_EDITOR.validate(CREATURE_EDITOR.blank('homebrew_beast', 'Teste')).ok).toBe(true);
    for (const creature of loadSrdCompendium().creatures) {
      expect(CREATURE_EDITOR.validate({ ...creature, id: 'homebrew_copy' }).ok, creature.id).toBe(true);
    }
  });

  it('uses the NPC sheet as its frame instead of an item projection', () => {
    expect(CREATURE_EDITOR.project).toBeUndefined();
  });
});

describe('trap, hazard and affliction editors (note 0243)', () => {
  const compendium = loadSrdCompendium();
  const editors = [[TRAP_EDITOR, compendium.traps], [HAZARD_EDITOR, compendium.hazards], [AFFLICTION_EDITOR, compendium.afflictions]] as const;

  it('accepts blank entries and copies of every SRD trap, hazard and affliction', () => {
    for (const [editor, list] of editors) {
      expect(editor.validate(editor.blank('homebrew_entry', 'Teste')).ok, editor.kind).toBe(true);
      for (const entry of list) {
        expect(editor.validate({ ...entry, id: 'homebrew_copy' }).ok, `${editor.kind}:${entry.id}`).toBe(true);
      }
    }
  });

  it('frames them in the item sheet with their own kind and details', () => {
    const pit = compendium.traps.find(t => t.id === 'spiked_pit');
    expect(TRAP_EDITOR.project?.({ ...pit, id: 'homebrew_pit' })).toMatchObject({
      customKind: { label: 'Armadilha' }, details: { Níveis: '1-4', Alvo: 'Quem a dispara' },
    });
    const plague = compendium.afflictions.find(a => a.id === 'sewer_plague');
    expect(AFFLICTION_EDITOR.project?.({ ...plague, id: 'homebrew_plague' })).toMatchObject({
      customKind: { label: 'Contágio' }, details: { Exposição: 'Constituição CD 11' },
    });
    expect(HAZARD_EDITOR.project?.(HAZARD_EDITOR.blank('homebrew_h', 'Gás'))).toMatchObject({ customKind: { label: 'Perigo' }, details: { Efeito: 'Aviso' } });
  });
});
