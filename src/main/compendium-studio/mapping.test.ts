import { describe, expect, it } from 'vitest';
import { ContentPayloadSchema, type ContentKind } from '../../shared/protocol/content';
import { blockedStudioRecords, mapStudioRecords, studioDefinitionId, studioPackageKey, type StudioNativeRecord } from './mapping';

function entry(exportId: string, collection: string, kind: ContentKind, definition: Record<string, unknown>): StudioNativeRecord {
  return { exportId, collection, sourcePack: 'original', sourceId: 'source_' + exportId,
    payload: ContentPayloadSchema.parse({ kind, definition: { ...definition, id: 'homebrew_' + exportId } }) };
}
const spell = (id: string, classes: string[]) => entry(id, 'spells', 'spell', {
  name: 'Fixture spell', level: 0, school: 'evocation', castingTime: '1 action', range: 'Self',
  components: { verbal: true, somatic: false }, duration: 'Instantaneous', concentration: false,
  ritual: false, classes, description: 'Keep the text original_class and original_spell.', resolution: [],
});
const cls = (id: string, spellId: string) => entry(id, 'classes', 'class', {
  name: 'Fixture class', hitDie: 8, primaryAbilities: ['wis'],
  levels: [{ level: 1, grants: [{ kind: 'choice', id: 'original_spell', count: 1, options: {
    pick: 'option', options: [{ id: 'original_class', name: 'First', grants: [
      { kind: 'effect', effect: { type: 'grant_spell', spellId, ability: 'wis', uses: 'at_will' } },
      { kind: 'choice', id: 'spell_list', count: 1, options: { pick: 'spell', lists: [id], maxLevel: 0 } },
    ], levels: [] }, { id: 'alternative', name: 'Second', grants: [], levels: [] }],
  } }] }],
});
const namespace = studioPackageKey({ id: 'fixture', source: 'fixture_module' });

describe('mapeamento de referências de pacote', () => {
  it('preserva a identidade ao renomear e reexportar um documento de módulo', () => {
    const key = studioPackageKey({ id: 'renamed', source: 'fixture_module' });
    expect(key).toBe(namespace);
    expect(studioDefinitionId(key, { sourcePack: 'p', sourceId: 'd' })).toBe(studioDefinitionId(namespace, { sourcePack: 'p', sourceId: 'd' }));
    expect(studioDefinitionId(key, { sourcePack: 'other', sourceId: 'd' })).not.toBe(studioDefinitionId(namespace, { sourcePack: 'p', sourceId: 'd' }));
  });

  it('resolve ciclos classe/magia e opções aninhadas sem trocar ids locais nem texto', () => {
    const records = [cls('original_class', 'original_spell'), spell('original_spell', ['original_class', 'srd_class'])];
    const result = mapStudioRecords(namespace, records, records, new Map([['class', new Set(['srd_class'])]]));
    const mappedClass = result.find(record => record.payload.kind === 'class');
    const mappedSpell = result.find(record => record.payload.kind === 'spell');
    expect(mappedClass).toBeDefined();
    expect(mappedSpell?.payload.definition).toMatchObject({ classes: [mappedClass?.payload.definition.id, 'srd_class'],
      description: 'Keep the text original_class and original_spell.' });
    expect(mappedClass?.payload.definition).toMatchObject({ levels: [{ grants: [
      { id: 'original_spell', options: { options: [{ id: 'original_class', grants: [
        { effect: { spellId: mappedSpell?.payload.definition.id } }, { options: { lists: [mappedClass?.payload.definition.id] } },
      ] }, { id: 'alternative' }] } },
    ] }] });
    expect(blockedStudioRecords(result).size).toBe(0);
  });

  it('propaga referências ausentes e não aceita tipo errado ou referência não jogável', () => {
    const records = [cls('original_class', 'original_spell'), spell('original_spell', ['missing_class', 'other_spell'])];
    const result = mapStudioRecords(namespace, [...records, { exportId: 'other_spell', collection: 'spells', sourcePack: 'other', sourceId: 'id' }],
      records, new Map());
    expect(result[1]?.problems).toEqual([
      expect.objectContaining({ id: 'missing_class', reason: 'missing' }),
      expect.objectContaining({ id: 'other_spell', reason: 'wrong_kind' }),
    ]);
    expect(blockedStudioRecords(result)).toEqual(new Set(['original_spell', 'original_class']));
    const unavailable = mapStudioRecords(namespace, records, records.slice(0, 1), new Map());
    expect(unavailable[0]?.problems).toContainEqual(expect.objectContaining({ id: 'original_spell', reason: 'unavailable' }));
  });

  it('recusa duas entradas que reivindicam a mesma origem', () => {
    const original = spell('original_spell', []);
    const duplicate = { ...original, exportId: 'duplicate' };
    expect(() => mapStudioRecords(namespace, [original, duplicate], [original, duplicate], new Map())).toThrow('Identidade de origem repetida');
  });
});
