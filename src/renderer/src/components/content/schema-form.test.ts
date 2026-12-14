import { loadSrdCompendium } from 'rules-engine';
import { SpeciesSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import { BACKGROUND_EDITOR, FEAT_EDITOR, SPECIES_EDITOR } from './content-kinds';
import { fieldLabel, valueLabel } from './labels';
import { itemSummary } from './SchemaForm';
import {
  defaultFor, discriminatorOf, issuesByPath, isObject, itemsOf, type JsonValue, resolve, switchVariant,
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
    expect(grants.map((v, i) => variantKey(v, 'kind', i))).toEqual(['effect', 'feature', 'feat', 'choice', 'ability_increase']);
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
    const sheet = SPECIES_EDITOR.project({ ...dwarf, id: 'homebrew_dwarf' } as unknown as JsonValue);
    expect(sheet).toMatchObject({ id: 'homebrew_dwarf', subtype: 'species', details: { creatureType: 'Humanoide', size: 'Médio', speed: 30, darkvision: 120 } });
    expect(SpeciesSchema.safeParse({ ...dwarf, id: 'homebrew_dwarf' }).success).toBe(true);
  });

  it('labels fields and values in Portuguese, with a readable fallback', () => {
    expect(fieldLabel('creatureType')).toBe('Tipo de criatura');
    expect(valueLabel('ability_increase')).toBe('Aumento de atributo');
    expect(valueLabel('damage_twice')).toBe('damage twice');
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
    expect(BACKGROUND_EDITOR.project({ ...acolyte, id: 'homebrew_acolyte' } as unknown as JsonValue)).toMatchObject({
      subtype: 'background', details: { abilityScores: 'Inteligência, Sabedoria, Carisma', originFeat: 'magic initiate cleric', skills: 'insight, religion' },
    });
    const asi = compendium.feats.find(f => f.id === 'ability_score_improvement');
    expect(FEAT_EDITOR.project({ ...asi, id: 'homebrew_asi' } as unknown as JsonValue)).toMatchObject({
      subtype: 'feat', details: { featType: 'general', prerequisites: 'Nível 4+', repeatable: true },
    });
  });
});
