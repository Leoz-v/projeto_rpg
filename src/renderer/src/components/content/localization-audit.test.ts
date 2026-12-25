import { expect, test } from 'vitest';
import { z } from 'zod';
import { FlatBonusTargetSchema, RollTargetSchema } from 'rules-engine/schemas';
import { CONTENT_EDITORS, ITEM_EDITOR, SPELL_EDITOR } from './content-kinds';
import { fieldLabel, fieldValueLabel, valueLabel, variantLabel } from './labels';
import { discriminatorOf, finiteTargetOptions, variantKey, variantsOf, type JsonSchema } from './schema-form';
import { editorErrorMap, localizedIssues } from './editor-validation';
import { referenceChoice } from './references';
import { declarationValueLabel } from './declaration-layout';

test('all declared editor fields and fixed options have localized labels', () => {
  const missingFields = new Set<string>();
  const missingOptions = new Set<string>();
  const humanize = (key: string) => key.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  const check = (value: unknown, label: string) => {
    if (typeof value === 'string' && !/^-?\d+(?:\.\d+)?$|^\d+d\d+$/.test(value) && label === humanize(value)) missingOptions.add(value);
  };
  for (const editor of [...CONTENT_EDITORS, ITEM_EDITOR]) {
    const root = editor.jsonSchema();
    const seen = new Set<JsonSchema>();
    function walk(node: JsonSchema) {
      if (seen.has(node)) return;
      seen.add(node);
      for (const [key, child] of Object.entries(node.properties ?? {})) {
        if (fieldLabel(key) === humanize(key)) missingFields.add(key);
        walk(child);
      }
      for (const value of [...(node.enum ?? []), node.const]) check(value, valueLabel(value));
      const variants = variantsOf(node, root);
      const discriminator = discriminatorOf(variants);
      for (const [index, variant] of variants.entries()) {
        const label = variantLabel(variant, discriminator, index);
        expect(label).not.toMatch(/^#\d+$/);
        check(variant.const ?? variantKey(variant, discriminator, index), label);
        walk(variant);
      }
      for (const child of [
        ...Object.values(node.$defs ?? {}), ...(node.prefixItems ?? []), node.propertyNames,
        typeof node.items === 'object' ? node.items : undefined,
        typeof node.additionalProperties === 'object' ? node.additionalProperties : undefined,
      ]) if (child) walk(child);
    }
    walk(root);
  }
  expect([...missingFields]).toEqual([]);
  expect([...missingOptions]).toEqual([]);
});

test('finite target selectors offer native codes with localized captions and no free-text narrowing', () => {
  for (const schema of [FlatBonusTargetSchema, RollTargetSchema]) {
    const json = z.toJSONSchema(schema, { io: 'input' }) as JsonSchema;
    const choices = finiteTargetOptions(json, json) ?? [];
    expect(choices).toContain('save.dex');
    expect(choices).toContain('attack.melee');
    expect(choices).toContain('skill.sleight_of_hand');
    expect(choices.every(value => schema.safeParse(value).success)).toBe(true);
    expect(choices.every(value => valueLabel(value) !== value)).toBe(true);
    expect(declarationValueLabel('skill.sleight_of_hand', json, json)).toBe('Perícia: Prestidigitação');
  }
  expect(finiteTargetOptions({ anyOf: [{ type: 'string', pattern: '^x.*$' }, { const: 'self' }] }, {})).toBeUndefined();
  expect(fieldValueLabel('armorCategory', 'medium')).toBe('Média');
  expect(fieldValueLabel('category', 'medium', ['light', 'medium', 'heavy', 'shield'])).toBe('Média');
  expect(fieldValueLabel('rarity', 'legendary')).toBe('Lendário');
  expect(fieldValueLabel('lootType', 'material')).toBe('Material');
  expect(valueLabel('medium')).toBe('Médio');
});

test('localized validation is scoped to editor and preserves source strings and native identifiers', () => {
  const source = SPELL_EDITOR.blank('homebrew_example', 'Example Spell');
  expect(SPELL_EDITOR.validate(source)).toMatchObject({ ok: true, payload: { definition: { name: 'Example Spell', castingTime: 'Action' } } });
  const names = referenceChoice([{ id: 'source_original', name: 'Original English Name' }]);
  expect(variantLabel(names.oneOf?.[0] ?? {}, undefined, 0)).toBe('Original English Name');
  const bad = z.strictObject({ name: z.string().min(3), count: z.int().min(2), school: z.enum(['abjuration', 'evocation']) });
  const result = bad.safeParse({ name: '', count: 1, school: 'invalid' }, { error: editorErrorMap });
  expect(result.success).toBe(false);
  if (!result.success) expect(result.error.issues.map(issue => issue.message)).toEqual([
    'Informe pelo menos 3 caracteres.', 'O valor deve ser maior ou igual a 2.', 'Escolha uma das opções: Abjuração, Evocação.',
  ]);
  expect(localizedIssues([{ code: 'custom', path: ['range'], message: 'range exige (e é exigido por) range ou thrown' }])[0]?.message).toContain('Informe o alcance');
});
