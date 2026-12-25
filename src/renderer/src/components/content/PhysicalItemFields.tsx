import type { ReactNode } from 'react';
import { itemProperty } from '../../tidy/quadrone/sheets/item/item-presentation';
import { COIN_LABEL } from '../roll-tables/generated';
import { fieldLabel, fieldValueLabel, valueLabel } from './labels';
import { isObject, itemsOf, resolve, variantsOf, type JsonObject, type JsonSchema, type JsonValue } from './schema-form';

export const DIRECT_ITEM_FIELDS = new Set(['weight','perPurchase','rarity','lootType','lootSubtype','trinket','reach','strength','checkBonus','focus','versatileDice','ammunition']);
type Change = (value: JsonValue) => void;
type Issues = ReadonlyMap<string, string[]>;
interface Form { source: JsonObject; change: Change; issues: Issues; idPrefix: string }

/** Clear only optional metadata and dependent fields that are no longer legal. */
export function changePhysicalItemField(source: JsonObject, key: string, value: JsonValue | undefined): JsonObject {
  const next=value===undefined?Object.fromEntries(Object.entries(source).filter(([field])=>field!==key)):{...source,[key]:value};
  if(key==='lootType' && value===undefined) {
    delete next.lootSubtype;
    if(source.kind==='gear' && source.trinket===undefined) delete next.rarity;
  }
  if(key==='consumable' && value===false) { delete next.consumableType; delete next.consumableSubtype; }
  if(key==='attackKind' && value==='ranged') delete next.reach;
  if(key==='properties' && Array.isArray(value)) {
    if(!value.includes('versatile')) delete next.versatileDice;
    if(!value.includes('range') && !value.includes('thrown')) delete next.range;
    if(!value.includes('ammunition')) delete next.ammunition;
  }
  return next;
}
export function itemFieldRelevant(source:JsonObject,key:string):boolean {
  if(Object.hasOwn(source,key))return true;
  const properties=Array.isArray(source.properties)?source.properties:[];
  if(key==='versatileDice')return properties.includes('versatile');
  if(key==='range')return properties.includes('range')||properties.includes('thrown');
  if(key==='ammunition')return properties.includes('ammunition');
  if(key==='reach')return source.attackKind==='melee';
  if(key==='lootType')return source.consumable!==true;
  if(key==='lootSubtype')return source.lootType!==undefined;
  if(key==='trinket')return source.lootType==='junk';
  if(key==='focus')return source.consumable!==true;
  if(key==='rarity'&&source.kind==='gear')return source.lootType!==undefined||source.trinket!==undefined;
  return true;
}
function Field({label,id,errors,children}: {label:string;id:string;errors?:readonly string[]|undefined;children:ReactNode}) {
  return <div className="native-item-field"><label htmlFor={id}>{label}</label>{children}
    {errors?.length ? <p id={id+'-error'} className="error schema-error">{errors.join(' · ')}</p>:null}
  </div>;
}
export function DirectItemField({field,node,root,source,change,issues,idPrefix}:Form&{field:string;node:JsonSchema;root:JsonSchema}) {
  const id=idPrefix+'-'+field, label=fieldLabel(field), value=source[field], errors=issues.get(field), shape=resolve(node,root);
  const update=(next:JsonValue|undefined)=>{change(changePhysicalItemField(source,field,next));};
  const props={id,'aria-invalid':errors?.length?true:undefined,'aria-describedby':errors?.length?id+'-error':undefined};
  const options=shape.enum?.map(option=>({value:String(option),label:shape.referenceNames?.[String(option)]??fieldValueLabel(field,option,shape.enum)}))??variantsOf(shape,root).filter(option=>option.const!==undefined).map(option=>({value:String(option.const),label:option.title??fieldValueLabel(field,option.const)}));
  if(options.length) return <Field label={label} id={id} errors={errors}><select {...props} value={typeof value==='string'?value:''} onChange={e=>{update(e.target.value||undefined);}}>
    <option value="">Não declarado</option>{typeof value==='string'&&!options.some(option=>option.value===value)&&<option value={value}>{value} (indisponível)</option>}
    {options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>;
  if(shape.type==='number'||shape.type==='integer') return <Field label={label} id={id} errors={errors}><input {...props} type="number" value={typeof value==='number'?value:''} placeholder="—"
    min={shape.minimum} max={shape.maximum} step={shape.type==='integer'?1:shape.multipleOf??'any'} onChange={e=>{update(e.target.value===''?undefined:e.target.valueAsNumber);}}/></Field>;
  return <Field label={label} id={id} errors={errors}><input {...props} type="text" value={typeof value==='string'?value:''} maxLength={shape.maxLength} placeholder="—" onChange={e=>{update(e.target.value===''?undefined:e.target.value);}}/></Field>;
}
export function ItemCostFields({source,change,issues,idPrefix}:Form) {
  const cost=isObject(source.cost)?source.cost:{};
  const id=idPrefix+'-cost-amount';
  const update=(amount:number|undefined,coin:string)=>{change(changePhysicalItemField(source,'cost',amount===undefined?undefined:{amount,coin}));};
  return <div className="native-item-field native-item-cost" data-item-field="price"><label htmlFor={id}>Valor</label>
    <div className="native-item-cost-inputs"><input id={id} type="number" min={0} step="any" placeholder="—" value={typeof cost.amount==='number'?cost.amount:''} onChange={e=>{update(e.target.value===''?undefined:e.target.valueAsNumber,typeof cost.coin==='string'?cost.coin:'gp');}}/>
      <select aria-label="Moeda" value={typeof cost.coin==='string'?cost.coin:'gp'} disabled={typeof cost.amount!=='number'} onChange={e=>{if(typeof cost.amount==='number')update(cost.amount,e.target.value);}}>
        {Object.entries(COIN_LABEL).map(([coin,label])=><option key={coin} value={coin}>{label}</option>)}
      </select></div>{[...issues.entries()].filter(([key])=>key==='cost'||key.startsWith('cost.')).flatMap(([,messages])=>messages).map((error,i)=><p key={i} className="error schema-error">{error}</p>)}
  </div>;
}
export function ItemRangeFields({source,change,issues,idPrefix}:Form) {
  const range=isObject(source.range)?source.range:{};
  return <div className="native-item-field-wide native-item-dual-fields">{(['normal','long'] as const).map(key=>{
    const id=idPrefix+'-range-'+key;
    return <Field key={key} id={id} label={key==='normal'?'Alcance normal (ft)':'Alcance longo (ft)'} errors={issues.get('range.'+key)}><input id={id} type="number" min={1} step="any" value={typeof range[key]==='number'?range[key]:''} onChange={e=>{
      const next=e.target.value===''?Object.fromEntries(Object.entries(range).filter(([field])=>field!==key)):{...range,[key]:e.target.valueAsNumber};
      change(changePhysicalItemField(source,'range',next));
    }}/></Field>;
  })}{issues.get('range')?.map((message,index)=><p key={index} className="error schema-error">{message}</p>)}</div>;
}
export function ItemProperties({node,root,source,change,issues}:Omit<Form,'idPrefix'>&{node:JsonSchema;root:JsonSchema}) {
  const shape=itemsOf(resolve(node,root)),values=shape?resolve(shape,root).enum??[]:[];
  const selected=Array.isArray(source.properties)?source.properties:[];
  return <fieldset className="native-item-properties native-item-field-wide"><legend>Propriedades</legend><div className="native-item-property-options">
    {values.filter((value):value is string=>typeof value==='string').map(value=><label className="native-item-property" key={value} title={itemProperty(value).hint}><input type="checkbox" checked={selected.includes(value)} onChange={e=>{
      change(changePhysicalItemField(source,'properties',e.target.checked?[...selected,value]:selected.filter(p=>p!==value)));
    }}/><span>{itemProperty(value).label}</span></label>)}</div>{issues.get('properties')?.map((error,i)=><p className="error schema-error" key={i}>{error}</p>)}</fieldset>;
}

export function ItemDamageFields({node,root,source,change,issues,idPrefix}:Form&{node:JsonSchema;root:JsonSchema}) {
  const damage=isObject(source.damage)?source.damage:{};
  const shape=resolve(node,root);
  const types=shape.properties?.type?resolve(shape.properties.type,root).enum??[]:[];
  const update=(key:string,value:string)=>{change(changePhysicalItemField(source,'damage',{...damage,[key]:value}));};
  const diceId=idPrefix+'-damage-dice',typeId=idPrefix+'-damage-type';
  return <div className="native-item-field-wide native-item-dual-fields">
    <Field id={diceId} label="Dano base" errors={issues.get('damage.dice')}><input id={diceId} value={typeof damage.dice==='string'?damage.dice:''} placeholder="1d8" onChange={e=>{update('dice',e.target.value);}}/></Field>
    <Field id={typeId} label="Tipo de dano" errors={issues.get('damage.type')}><select id={typeId} value={typeof damage.type==='string'?damage.type:''} onChange={e=>{update('type',e.target.value);}}>
      <option value="" disabled>Escolha…</option>{types.filter((type):type is string=>typeof type==='string').map(type=><option key={type} value={type}>{valueLabel(type)}</option>)}
    </select></Field>
    {issues.get('damage')?.map((message,index)=><p className="error schema-error" key={index}>{message}</p>)}
  </div>;
}
