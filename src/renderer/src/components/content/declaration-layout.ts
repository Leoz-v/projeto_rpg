import { fieldLabel, fieldValueLabel, valueLabel } from './labels';
import { defaultFor, finiteTargetOptions, discriminatorOf, isNullable, isObject, itemsOf, resolve, switchVariant, variantIndex, variantsOf, type JsonSchema, type JsonValue } from './schema-form';

interface FieldGroup { title: string; keys: readonly string[] }
const group = (title: string, ...keys: string[]): FieldGroup => ({ title, keys });
const GROUPS = [
  group('Identificação', 'id', 'name', 'label', 'description', 'note', 'reminder'),
  group('Concessão e escolhas', 'feature', 'featId', 'options', 'grants', 'levels', 'categories', 'from', 'pick', 'group', 'requires', 'limits', 'grantAs', 'prerequisite', 'repeatable'),
  group('Ativação e alcance', 'activation', 'time', 'when', 'on', 'target', 'targets', 'count', 'range', 'rangeFeet', 'reach', 'longRange', 'area', 'duration', 'conditionsEnd', 'at', 'onDamage', 'zone'),
  group('Rolagem e salvaguarda', 'attackKind', 'ability', 'dc', 'save', 'check', 'toHit', 'attackBonus', 'saveDc', 'onMiss', 'onSuccess', 'onSuccessNextAttack', 'repeat', 'autoSuccessIfImmune'),
  group('Dano e cura', 'damage', 'healing', 'dice', 'damageType', 'damageTypes', 'type', 'perSlot', 'addModifier', 'temporary', 'split', 'drain'),
  group('Efeitos e condições', 'effect', 'effects', 'upcast', 'onFailEffects', 'onHitConditions', 'onFailConditions', 'endConditions', 'condition', 'conditions', 'conditionChoice', 'breaksConcentration', 'whileCondition', 'stage', 'boost'),
  group('Recursos e recuperação', 'itemId', 'costGp', 'consumed', 'charges', 'casting', 'spells', 'spellId', 'spellIds', 'uses', 'resource', 'recharge', 'regain', 'regainDice', 'lastCharge', 'consumption', 'consume', 'quantity', 'cost', 'costs', 'resourceId', 'use'),
  group('Valor e limites', 'amount', 'value', 'bonus', 'max', 'min', 'minLevel', 'maxLevel', 'abilityOptions', 'base', 'size', 'movement', 'speed'),
] as const;

// Native equivalents of the advancement/activity configuration sections.
// Do not infer Foundry fields: each key is filtered against the actual variant.
const GRANT_GROUPS: Readonly<Record<string, readonly FieldGroup[]>> = {
  ability_increase:[group('Aumento de atributo','ability','amount','max')],
  choice:[group('Escolha do personagem','id','count','options')],
  equipment:[group('Identidade da concessão','id','name'),group('Equipamento concedido','items'),group('Moedas concedidas','currency')],
  feature:[group('Característica concedida','feature')],
  feat:[group('Talento concedido','featId')],
  effect:[group('Efeito concedido','effect')],
  attack:[group('Ataque de magia','attackKind','count','onMiss'),group('Dano e absorção','damage','drain'),group('Ao acertar','onHitConditions','conditionsEnd')],
  save:[group('Salvaguarda','ability','onSuccess','autoSuccessIfImmune','onSuccessNextAttack'),group('Alvos e área','count','zone'),group('Dano na falha','damage'),group('Consequências da falha','onFailConditions','onFailEffects','conditionChoice','options','breaksConcentration','conditionsEnd'),group('Salvaguarda repetida','repeat')],
  damage:[group('Projéteis e dano direto','count','damage')],
  heal:[group('Cura dos alvos','count','healing','temporary','split'),group('Condições removidas','endConditions')],
  buff:[group('Benefícios e penalidades','effects','upcast','options','endConditions'),group('Alvos','count')],
  condition:[group('Condições impostas','conditions','conditionsEnd','count')],
  teleport:[group('Deslocamento e destino','distanceFeet','distancePerSlotFeet','animation','count')],
};
function specificGroups(shape:JsonSchema):readonly FieldGroup[]{
  const kind=shape.properties?.kind?.const;
  if(typeof kind==='string') return GRANT_GROUPS[kind]??[];
  const pick=shape.properties?.pick?.const;
  if(typeof pick==='string') {
    if(pick==='option') return [group('Opções de progressão','group','options')];
    if(pick==='spell'||pick==='known_spell') return [group('Lista e limites de magia','lists','classId','minLevel','maxLevel','school','ritual','requires'),group('Reforço e concessão','boost','grantAs')];
    return [group('Opções e limites','categories','from','max','limits','melee','proficient')];
  }
  const type=shape.properties?.type?.const;
  if(type==='grant_spell') return [group('Magia concedida','spellId','ability','uses')];
  if(type==='grant_proficiency') return [group('Proficiência concedida','category','id')];
  return [];
}
/** Present every property exactly once. Grouping is visual, not a second rule schema. */
export function declarationGroups(shape: JsonSchema, root: JsonSchema, discriminator?: string): FieldGroup[] {
  const available = Object.entries(shape.properties ?? {}).filter(([key,node]) => key !== discriminator && !(shape.required?.includes(key) && resolve(node,root).const !== undefined)).map(([key])=>key);
  const assigned = new Set<string>();
  const result: FieldGroup[] = [];
  for(const {title,keys} of [...specificGroups(shape),...GROUPS]){
    const present=keys.filter(key=>available.includes(key)&&!assigned.has(key));
    if(!present.length)continue;
    present.forEach(key=>assigned.add(key));
    result.push({title,keys:present});
  }
  const remaining=available.filter(key=>!assigned.has(key));
  if(remaining.length) result.push({title:'Configuração adicional',keys:remaining});
  return result;
}

export function objectVariants(node: JsonSchema, root: JsonSchema): { discriminator: string; variants: JsonSchema[] } | undefined {
  const variants=variantsOf(resolve(node,root),root);
  const discriminator=discriminatorOf(variants);
  return discriminator && variants.every(variant=>variant.properties!==undefined) ? {discriminator,variants} : undefined;
}

/** A formula can match several string branches (normal or campaign dice).
 * The distinction is a validation constraint, not a meaningful UI choice. */
export function isTextDeclarationUnion(node: JsonSchema, root: JsonSchema): boolean {
  const shape=resolve(node,root);
  const variants=variantsOf(shape,root);
  return !isNullable(shape)&&variants.length>1&&variants.every(variant=>variant.type==='string'&&variant.const===undefined&&variant.enum===undefined);
}

export function isDeclarationList(node: JsonSchema, root: JsonSchema): boolean {
  const shape=resolve(node,root);
  const item=itemsOf(shape);
  if(shape.type!=='array'||!item||shape.prefixItems) return false;
  const child=resolve(item,root);
  return !!child.properties || objectVariants(child,root)!==undefined;
}

/** Required declaration collections start empty, not with an arbitrary first
 * rule produced by defaultFor's minItems scaffolding. Validation asks the GM
 * to add the actual intended rows. Explicit schema defaults are preserved. */
function clearImplicitDeclarations(node:JsonSchema,root:JsonSchema,value:JsonValue):JsonValue {
  const shape=resolve(node,root);
  if(shape.default!==undefined)return value;
  if(isDeclarationList(shape,root))return [];
  if(!isObject(value))return value;
  const variants=variantsOf(shape,root);
  const selected=variants[variantIndex(variants,discriminatorOf(variants),value)]??shape;
  return Object.fromEntries(Object.entries(value).map(([key,entry])=>{
    const child=selected.properties?.[key];
    return [key,child?clearImplicitDeclarations(child,root,entry):entry];
  }));
}
export function initialDeclaration(node:JsonSchema,root:JsonSchema):JsonValue {
  return clearImplicitDeclarations(node,root,defaultFor(node,root));
}
export function switchDeclaration(previous:JsonValue|undefined,variant:JsonSchema,root:JsonSchema):JsonValue {
  const next=switchVariant(previous,variant,root);
  if(!isObject(previous)||!isObject(next))return clearImplicitDeclarations(variant,root,next);
  return Object.fromEntries(Object.entries(next).map(([key,entry])=>{
    const child=variant.properties?.[key];
    return [key,child&&!Object.hasOwn(previous,key)?clearImplicitDeclarations(child,root,entry):entry];
  }));
}

/** A reference label belongs to the choice from the real catalogue, never to an inferred ID. */
export function declarationValueLabel(value: JsonValue, node: JsonSchema | undefined, root: JsonSchema, field = ''): string {
  if(value===null) return '—';
  if(typeof value==='boolean') return value?'Sim':'Não';
  if(typeof value==='number') return String(value);
  if(typeof value!=='string') return '';
  const shape=node&&resolve(node,root);
  const choice=shape&&variantsOf(shape,root).find(variant=>variant.const===value||variant.enum?.includes(value));
  if (shape?.referenceNames && Object.hasOwn(shape.referenceNames, value)) return shape.referenceNames[value] ?? value;
  if (choice?.title) return choice.title;
  return shape && (shape.enum || choice || shape.const !== undefined || finiteTargetOptions(shape, root)?.includes(value))
    ? fieldValueLabel(field, value, shape.enum) : value;
}

export function declarationTitle(value: JsonValue | undefined, node: JsonSchema | undefined, root: JsonSchema, index: number): string {
  if(!isObject(value)) return `Item ${index+1}`;
  const shape=node&&resolve(node,root);
  const variant=shape&&objectVariants(shape,root);
  const discriminator=variant?.discriminator;
  const selected=variant?.variants[variantIndex(variant.variants,discriminator,value)];
  const properties=selected?.properties??shape?.properties;
  const type=typeof value.kind==='string'?value.kind:typeof value.type==='string'?value.type:typeof value.pick==='string'?value.pick:undefined;
  const name=typeof value.name==='string'&&value.name?value.name:typeof value.label==='string'&&value.label?value.label:undefined;
  if(name) return name;
  if(isObject(value.feature)&&typeof value.feature.name==='string'&&value.feature.name) return value.feature.name;
  if(value.type==='grant_proficiency'&&typeof value.id==='string') return valueLabel(value.type)+': '+declarationValueLabel(value.id,properties?.id,root);
  if(isObject(value.effect)&&typeof value.effect.type==='string') return declarationTitle(value.effect,properties?.effect,root,index);
  if(typeof value.featId==='string') return declarationValueLabel(value.featId,properties?.featId,root);
  if(typeof value.spellId==='string') return declarationValueLabel(value.spellId,properties?.spellId,root);
  if(typeof value.itemId==='string') return declarationValueLabel(value.itemId,properties?.itemId,root);
  return type?valueLabel(type):`Item ${index+1}`;
}

export function declarationBadge(value: JsonValue): string[] {
  if(!isObject(value)) return [];
  const result: string[]=[];
  if(typeof value.kind==='string') result.push(valueLabel(value.kind));
  if(typeof value.pick==='string') result.push(valueLabel(value.pick));
  if(typeof value.ability==='string') result.push(valueLabel(value.ability));
  if(typeof value.amount==='number') result.push((value.amount>=0?'+':'')+String(value.amount));
  if(typeof value.max==='number') result.push('Máx. '+String(value.max));
  if(typeof value.dice==='string') result.push(value.dice);
  if(Array.isArray(value.damage)) {
    const formulas=value.damage.flatMap(row=>isObject(row)&&typeof row.dice==='string'?[row.dice]:[]);
    if(formulas.length) result.push(formulas.join(' + '));
  }
  if(typeof value.count==='number') result.push(String(value.count)+' escolhas');
  if(isObject(value.count)&&typeof value.count.base==='number') result.push('Alvos/ataques: '+String(value.count.base));
  if(typeof value.rarity==='string') result.push(fieldValueLabel('rarity',value.rarity));
  if(typeof value.onSuccess==='string') result.push('Sucesso: '+valueLabel(value.onSuccess));
  return [...new Set(result)];
}

/**
 * Generate only IDs owned by a newly created native declaration. An effect
 * that names an existing proficiency, resource or other rule retains its
 * reference field for the user to configure.
 */
export function seedDeclarationIds(value: JsonValue, field: string, createId: () => string): JsonValue {
  if(Array.isArray(value)) return value.map(row=>seedDeclarationIds(row,field,createId));
  if(!isObject(value)) return value;
  const result=Object.fromEntries(Object.entries(value).map(([key,entry])=>[key,seedDeclarationIds(entry,key,createId)]));
  const localIdentity=value.kind==='choice'||value.kind==='equipment'||(field==='feature'&&Object.hasOwn(value,'name'))||
    (field==='options'&&Object.hasOwn(value,'name'))||
    (field==='variants'&&Object.hasOwn(value,'name')&&Object.hasOwn(value,'rarity'))||
    (field==='activities'&&Object.hasOwn(value,'name')&&Object.hasOwn(value,'use'));
  if(localIdentity&&value.id==='') result.id=createId();
  return result;
}

/** Identifiers can be referenced by other declarations; copying them blindly is unsafe. */
export function canDuplicateDeclaration(value: JsonValue): boolean {
  if(Array.isArray(value)) return value.every(canDuplicateDeclaration);
  if(!isObject(value)) return true;
  return !Object.hasOwn(value,'id')&&Object.values(value).every(canDuplicateDeclaration);
}

export function declarationIcon(value: JsonValue): string {
  if(!isObject(value)) return 'fas fa-list';
  const type=value.kind??value.type??value.pick;
  if(type==='attack'||type==='weapon_attack'||type==='damage') return 'fas fa-burst';
  if(type==='save') return 'fas fa-shield-halved';
  if(type==='heal') return 'fas fa-heart';
  if(type==='equipment') return 'fas fa-box-open';
  if(type==='choice') return 'fas fa-list-check';
  if(type==='feature'||type==='feat') return 'fas fa-star';
  if(type==='ability_increase') return 'fas fa-arrow-up-right-dots';
  if(type==='effect'||type==='buff'||type==='condition') return 'fas fa-bolt';
  if(type==='spell'||type==='cast') return 'fas fa-wand-sparkles';
  return 'fas fa-gear';
}

/** Preserve actual referenced IDs, including proficiency and resource keys.
 * Locally generated IDs on named features/choices are implementation detail. */
export function declarationSummaryEntries(value:Record<string,JsonValue>): [string,JsonValue][] {
  const localIdentity=value.kind==='choice'||value.kind==='equipment'||(typeof value.name==='string'&&
    (Object.hasOwn(value,'grants')||Object.hasOwn(value,'rarity')||(!value.type&&Object.hasOwn(value,'description'))));
  return Object.entries(value).filter(([key])=>key!=='id'||!localIdentity);
}
export function declarationSummaryLabel(value:Record<string,JsonValue>,key:string):string {
  if(key==='id'&&value.type==='grant_proficiency') return typeof value.category==='string'?valueLabel(value.category):'Proficiência';
  return fieldLabel(key);
}
