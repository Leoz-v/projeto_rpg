import { describe, expect, it } from 'vitest';
import { contentEditorOf } from './content-kinds';
import { canDuplicateDeclaration, declarationBadge, declarationGroups, declarationSummaryEntries, declarationSummaryLabel, declarationTitle, declarationValueLabel, initialDeclaration, isDeclarationList, isTextDeclarationUnion, objectVariants, seedDeclarationIds, switchDeclaration } from './declaration-layout';
import { defaultFor, discriminatorOf, itemsOf, resolve, variantIndex, variantsOf, type JsonSchema } from './schema-form';
import { variantLabel } from './labels';
import { EMPTY_REFS, withReferences } from './references';
import type { ContentKind } from '../../../../shared/protocol';

function required<T>(value:T|undefined):T {
  if(value===undefined) throw new Error('schema ausente');
  return value;
}

describe('native declaration configuration', () => {
  it.each<ContentKind>(['species','background','feat','class','subclass','spell','item'])('keeps all supported nested fields reachable in %s',kind=>{
    const editor=contentEditorOf(kind);
    if(!editor) throw new Error('editor ausente');
    const root=editor.jsonSchema();
    const seen=new Set<JsonSchema>();
    let visited=0;
    const walk=(node:JsonSchema,skip?:string)=>{
      const shape=resolve(node,root);
      if(seen.has(shape)) return;
      seen.add(shape);
      if(shape.properties){
        visited++;
        const expected=Object.entries(shape.properties).filter(([key,child])=>key!==skip&&!(shape.required?.includes(key)&&resolve(child,root).const!==undefined)).map(([key])=>key);
        const actual=declarationGroups(shape,root,skip).flatMap(group=>[...group.keys]);
        expect(actual.sort()).toEqual(expected.sort());
        expect(new Set(actual).size).toBe(actual.length);
        Object.values(shape.properties).forEach(child=>{walk(child);});
      }
      const variants=variantsOf(shape,root);
      const discriminator=discriminatorOf(variants);
      variants.forEach(variant=>{walk(variant,discriminator);});
      const child=itemsOf(shape);
      if(child) walk(child);
      shape.prefixItems?.forEach(item=>{walk(item);});
    };
    walk(root);
    expect(visited).toBeGreaterThan(2);
  });

  it('selects the correct native proficiency category and keeps its identifier field',()=>{
    const editor=required(contentEditorOf('item'));
    const root=editor.jsonSchema();
    const gear=required(variantsOf(root,root).find(row=>row.properties?.kind?.const==='gear'));
    const effects=required(itemsOf(resolve(gear.properties?.effects??{},root)));
    const branches=variantsOf(resolve(effects,root),root);
    const proficiencyLabels=new Set<string>();
    for(const [category,id] of [['skill','arcana'],['save','dex'],['armor','shield'],['tool','thieves_tools'],['weapon','simple'],['language','common']]){
      const selected=branches[variantIndex(branches,discriminatorOf(branches),{type:'grant_proficiency',category,id})];
      expect(selected?.properties?.type?.const).toBe('grant_proficiency');
      expect(selected?.properties?.category?.const).toBe(category);
      expect(selected?.properties?.id).toBeDefined();
      expect(selected).toBeDefined();
      proficiencyLabels.add(variantLabel(required(selected),discriminatorOf(branches),0));
    }
    expect(proficiencyLabels.size).toBe(6);
  });

  it('offers every actual grant variant and creates the selected native type',()=>{
    const editor=contentEditorOf('feat');
    if(!editor) throw new Error('editor ausente');
    const root=editor.jsonSchema();
    const list=root.properties?.grants;
    if(!list) throw new Error('concessões ausentes');
    const child=itemsOf(resolve(list,root));
    if(!child) throw new Error('concessão ausente');
    const choices=objectVariants(child,root);
    expect(choices?.discriminator).toBe('kind');
    const variant=choices?.variants.find(entry=>entry.properties?.kind?.const==='ability_increase');
    if(!variant)throw new Error('variante ausente');
    expect(defaultFor(variant,root)).toMatchObject({kind:'ability_increase',ability:'str',amount:1,max:1});
    expect(isDeclarationList(list,root)).toBe(true);
  });

  it('treats normal and campaign dice constraints as one text field, not two choices',()=>{
    const formula:JsonSchema={anyOf:[{type:'string',pattern:'^dice$'},{type:'string',maxLength:100}]};
    expect(isTextDeclarationUnion(formula,formula)).toBe(true);
    expect(isTextDeclarationUnion({anyOf:[{type:'string',const:'full'},{type:'object',properties:{dice:{type:'string'}}}]},formula)).toBe(false);
    expect(isTextDeclarationUnion({anyOf:[{type:'string'},{type:'null'}]},formula)).toBe(false);
  });

  it('retains optional literal flags and excludes fixed discriminators',()=>{
    const root:JsonSchema={type:'object',properties:{kind:{const:'damage'},dice:{type:'string'},addModifier:{const:true}},required:['kind','dice']};
    const keys=declarationGroups(root,root,'kind').flatMap(group=>group.keys);
    expect(keys).toEqual(['dice','addModifier']);
  });

  it('names references from the catalogue and preserves free text verbatim',()=>{
    const editor=contentEditorOf('feat');
    if(!editor)throw new Error('editor ausente');
    const root=withReferences(editor.jsonSchema(),{...EMPTY_REFS,feats:[{id:'native_feat',name:'Meu Talento'}]});
    const list=root.properties?.grants;
    const child=list&&itemsOf(resolve(list,root));
    expect(declarationTitle({kind:'feat',featId:'native_feat'},child,root,0)).toBe('Meu Talento');
    expect(declarationValueLabel('Texto: A-B', {type:'string'},root)).toBe('Texto: A-B');
    expect(declarationValueLabel('dex',{enum:['str','dex']},root)).toBe('Destreza');
  });

  it('requires choosing real activity parts instead of implicitly adding the first rule',()=>{
    const effect:JsonSchema={type:'object',properties:{kind:{const:'heal'},dice:{type:'string'}},required:['kind','dice']};
    const root:JsonSchema={type:'object',properties:{parts:{type:'array',items:effect,minItems:1}},required:['parts']};
    expect(defaultFor(root,root)).toEqual({parts:[{kind:'heal',dice:''}]});
    expect(initialDeclaration(root,root)).toEqual({parts:[]});
    expect(switchDeclaration({parts:[{kind:'heal',dice:'2d6'}]},root,root)).toEqual({parts:[{kind:'heal',dice:'2d6'}]});
  });

  it('allocates only new declaration identities and leaves real rule references untouched',()=>{
    let counter=0;
    const makeId=()=> 'decl_'+String(++counter);
    const choice={kind:'choice',id:'',count:1,options:{pick:'option',options:[{id:'',name:'A',grants:[{kind:'effect',effect:{type:'grant_proficiency',category:'skill',id:''}}],levels:[]}]}};
    expect(seedDeclarationIds(choice,'grants',makeId)).toMatchObject({id:'decl_2',options:{options:[{id:'decl_1',grants:[{effect:{id:''}}]}]}});
    expect(seedDeclarationIds({kind:'choice',id:'existing'},'grants',makeId)).toEqual({kind:'choice',id:'existing'});
  });

  it('summarizes actual advancement and damage data without duplicating identifiers',()=>{
    expect(declarationBadge({kind:'ability_increase',ability:'dex',amount:2,max:20})).toContain('+2');
    expect(declarationBadge({kind:'save',damage:[{dice:'8d6',type:'fire'}]})).toContain('8d6');
    expect(canDuplicateDeclaration({kind:'ability_increase',ability:'str',amount:1,max:20})).toBe(true);
    expect(canDuplicateDeclaration({kind:'choice',id:'my_choice',options:{pick:'ability'}})).toBe(false);
    expect(canDuplicateDeclaration({kind:'feature',feature:{id:'my_feature',name:'A'}})).toBe(false);
  });
});

it('shows semantic identifiers and resolves native item proficiency names',()=>{
  const editor=required(contentEditorOf('item'));
  const root=withReferences(editor.jsonSchema(),{...EMPTY_REFS,items:[{id:'native_tool',name:'Minha ferramenta'}]});
  const gear=required(variantsOf(root,root).find(row=>row.properties?.kind?.const==='gear'));
  const effects=required(itemsOf(resolve(gear.properties?.effects??{},root)));
  const branches=variantsOf(resolve(effects,root),root);
  const tool={type:'grant_proficiency',category:'tool',id:'native_tool'};
  const selected=required(branches[variantIndex(branches,discriminatorOf(branches),tool)]);
  expect(declarationTitle(tool,effects,root,0)).toBe('Proficiência concedida: Minha ferramenta');
  expect(declarationValueLabel(tool.id,selected.properties?.id,root)).toBe('Minha ferramenta');
  expect(declarationSummaryEntries(tool)).toContainEqual(['id','native_tool']);
  expect(declarationSummaryLabel(tool,'id')).toBe('Ferramenta');
  expect(declarationSummaryEntries({type:'resource',id:'my_resource',name:'Recurso'})).toContainEqual(['id','my_resource']);
  expect(declarationSummaryEntries({kind:'choice',id:'decl_new',count:1})).not.toContainEqual(['id','decl_new']);
});

it('allocates an identity for new named activity declarations', () => {
  expect(seedDeclarationIds({ id: '', name: 'Curativo', use: { parts: [] } }, 'activities', () => 'decl_activity')).toMatchObject({ id: 'decl_activity' });
});
