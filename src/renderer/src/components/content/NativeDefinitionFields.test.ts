import { describe, expect, it } from 'vitest';
import { contentEditorOf } from './content-kinds';
import { definitionGroups, definitionShape, nextProgressionLevel, replaceDefinitionGroup } from './NativeDefinitionFields';
import type { ContentKind } from '../../../../shared/protocol';
import { defaultFor, discriminatorOf, variantsOf } from './schema-form';

describe('native item definition editor', () => {
  it.each<ContentKind>(['species', 'background', 'feat', 'class', 'subclass', 'spell', 'item'])('keeps all fields of %s reachable exactly once', kind => {
    const editor = contentEditorOf(kind);
    if (!editor) throw new Error('editor ausente');
    const root = editor.jsonSchema();
    const variants = variantsOf(root, root);
    const values = variants.length ? variants.map(variant => defaultFor(variant, root)) : [editor.blank('homebrew_test','Teste')];
    for (const draft of values) {
      const shape = definitionShape(root, draft);
      const fields = definitionGroups(kind, shape).flatMap(group => [...group.fields]);
      const discriminator = discriminatorOf(variants);
      const expected = Object.keys(shape.properties ?? {}).filter(key => key !== 'name' && key !== 'id' && key !== discriminator);
      expect(fields.sort()).toEqual(expected.sort());
      expect(new Set(fields).size).toBe(fields.length);
    }
  });
  it('updates a tab without dropping identity, other tabs or hidden declarations', () => {
    const draft = {id:'homebrew_spell',name:'Teste',duration:'1 minute',ritual:true, resolution:[{kind:'heal'}]};
    expect(replaceDefinitionGroup(draft,['duration','ritual'],{duration:'Instantaneous',id:'changed'})).toEqual({
      id:draft.id,name:draft.name,duration:'Instantaneous',resolution:draft.resolution,
    });
  });
  it('uses the first available real level instead of creating duplicates', () => {
    expect(nextProgressionLevel([{level:3},{level:1}])).toBe(2);
    expect(nextProgressionLevel(Array.from({length:20},(_,i)=>({level:i+1})))).toBeUndefined();
  });
});
