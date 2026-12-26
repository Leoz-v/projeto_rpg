import { SpellDetailSection, SpellDetailValue } from '../../tidy/quadrone/sheets/item/SpellDetailsLayout';
import { spellActivityLabel } from '../../tidy/quadrone/sheets/item/activity-table-presentation';
import { SPELL_AREA_LABELS, spellTargetMode, spellTargetText } from '../../../../shared/spell-target-presentation';
import { AREA_DIMENSIONS, changeSpellArea, supportsAreaCount, updateSpellPartCount } from './spell-target-area';
import { SchemaField } from './SchemaForm';
import { isObject, itemsOf, resolve, variantsOf, type JsonObject, type JsonSchema, type JsonValue } from './schema-form';
import type { Area } from 'rules-engine/schemas';

interface Props {
  shape:JsonSchema;root:JsonSchema;source:JsonObject;change:(value:JsonValue)=>void;
  disabled:boolean;issues:ReadonlyMap<string,string[]>;idPrefix:string;preview?:boolean;
}
const without=(object:JsonObject,key:string)=>Object.fromEntries(Object.entries(object).filter(([name])=>name!==key));
const areaShape=(value:unknown):value is Area['shape']=>typeof value==='string'&&Object.hasOwn(AREA_DIMENSIONS,value);
const errors=(issues:ReadonlyMap<string,string[]>,path:string)=>issues.get(path)?.map((message,index)=><p className="error" key={index}>{message}</p>);

function SpellTargetCounts({shape,root,source,change,disabled,issues,idPrefix,preview}:Props) {
  const parts=Array.isArray(source.resolution)?source.resolution:[];
  const schema=shape.properties?.resolution&&itemsOf(resolve(shape.properties.resolution,root));
  const variants=schema?variantsOf(resolve(schema,root),root):[];
  const modeLabel={attacks:'Ataques',applications:'Aplicações de dano',targets:'Máximo de alvos',weapon:'Alvo do ataque',self:'Alvo do movimento'};
  return <SpellDetailSection title="Alvos">
    {!parts.length?<p className="hint">Nenhuma parte de resolução configurada. Os alvos seguem a descrição da magia.</p>:
      <div className="spell-target-parts">{parts.map((part,index)=>{
        if(!isObject(part)||typeof part.kind!=='string')return null;
        const mode=spellTargetMode(part.kind);
        if(!mode)return null;
        const label=typeof part.label==='string'&&part.label?part.label:spellActivityLabel(part.kind);
        const count=mode!=='weapon'&&mode!=='self'&&isObject(part.count)?part.count:undefined;
        const base=typeof count?.base==='number'?count.base:mode==='attacks'||mode==='applications'||mode==='weapon'||mode==='self'?1:undefined;
        const perSlot=typeof count?.perSlot==='number'?count.perSlot:undefined;
        const countNode=variants.find(variant=>variant.properties?.kind?.const===part.kind)?.properties?.count;
        const countSchema=countNode&&resolve(countNode,root);
        const baseNode=countSchema?.properties?.base;
        const editable=!!baseNode&&mode!=='self'&&mode!=='weapon';
        const path=['resolution',index,'count'] as const;
        const prefix=path.join('.');
        const scalingNode=countSchema?.properties?.perSlot;
        const update=(next:JsonObject|undefined)=>{change({...source,resolution:updateSpellPartCount(parts,index,next)});};
        return <fieldset key={index} className="spell-target-part" disabled={disabled||preview} aria-label={'Alvos: '+label}>
          <div className="spell-target-heading"><strong>{label}</strong><span className="font-label-medium">{modeLabel[mode]}</span></div>
          {preview||!editable?<SpellDetailValue label="Quantidade" value={spellTargetText(mode,base)+(perSlot?' · +'+String(perSlot)+' por círculo acima':'')}/>:
            <>
              <label className="spell-target-count-toggle"><input type="checkbox" checked={!!count} onChange={e=>{update(e.currentTarget.checked?{base:1}:undefined);}}/> {mode==='targets'?'Limitar alvos':'Quantidade explícita'}</label>
              {count?<div className="spell-target-numbers">
                <SchemaField node={{...baseNode,minimum:1,maximum:20}} root={root} value={count.base} path={[...path,'base']} label={modeLabel[mode]} issues={issues} idPrefix={idPrefix+'-targets'} onChange={next=>{update({...count,base:next});}}/>
                {scalingNode&&(source.level!==0||perSlot!==undefined)&&<SchemaField node={{...scalingNode,minimum:0,maximum:20}} root={root} value={perSlot??0} path={[...path,'perSlot']} label="+ por círculo acima" issues={issues} idPrefix={idPrefix+'-targets'} onChange={next=>{update(next===0?without(count,'perSlot'):{...count,perSlot:next});}}/>}
              </div>:<p className="hint">{spellTargetText(mode,base)}</p>}
              {errors(issues,prefix)}
            </>}
        </fieldset>;
      })}</div>}
    {!preview&&<p className="hint">Cada parte usa sua própria quantidade, até 20 alvos/aplicações mesmo no maior círculo ou patamar. Tipos de criatura, exceções e outras condições permanecem na descrição; não criam filtros automáticos.</p>}
  </SpellDetailSection>;
}
function SpellAreaFields({shape,root,source,change,disabled,issues,idPrefix,preview}:Props) {
  const area=isObject(source.area)?source.area:undefined;
  const kind=areaShape(area?.shape)?area.shape:undefined;
  const areaNode=shape.properties?.area;
  const variants=areaNode?variantsOf(resolve(areaNode,root),root):[];
  const variant=variants.find(v=>v.properties?.shape?.const===kind);
  const choose=(value:string)=>{
    if(value===''){change(without(source,'area'));return;}
    if(areaShape(value))change({...source,area:changeSpellArea(source.area,value)});
  };
  const update=(value:JsonObject)=>{change({...source,area:value});};
  return <SpellDetailSection title="Área de efeito">
    <fieldset disabled={disabled||preview} className="spell-field-controls spell-area-controls" data-item-field="area">
      <div className="spell-schema-row"><label className="schema-field"><span>Forma</span><select aria-label="Forma da área" value={kind??''} onChange={e=>{choose(e.currentTarget.value);}}>
        <option value="">Sem área</option>{Object.entries(SPELL_AREA_LABELS).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label></div>
      {area&&kind&&variant&&<>
        <div className="spell-area-dimensions" role="group" aria-label="Dimensões da área">
          {AREA_DIMENSIONS[kind].map(([key,label])=>variant.properties?.[key]&&<SchemaField key={key} node={{...variant.properties[key],minimum:5}} root={root} value={area[key]} path={['area',key]} label={label+' (ft)'} issues={issues} idPrefix={idPrefix} onChange={next=>{update({...area,[key]:next});}}/>)}
          <div className="spell-area-unit"><span className="spell-detail-label">Unidade</span><div className="spell-detail-read-value">Pés (ft)</div></div>
        </div>
        {kind==='cube'?<div className="spell-schema-row"><label className="schema-field"><span>Origem</span><select aria-label="Origem da área" value={typeof area.origin==='string'?area.origin:'point'} onChange={e=>{update({...area,origin:e.currentTarget.value});}}>
          <option value="point">Ponto escolhido</option><option value="self">Conjurador</option>
        </select>{errors(issues,'area.origin')}</label></div>:<SpellDetailValue label="Origem" value={kind==='sphere'||kind==='cylinder'?'Ponto escolhido':'Conjurador'}/>}
        {supportsAreaCount(kind)&&<div className="spell-schema-row"><label className="schema-field"><span>Quantidade de áreas</span><select aria-label="Quantidade de áreas" value={String(typeof area.count==='number'?area.count:1)} onChange={e=>{const n=Number(e.currentTarget.value);update(n===1?without(area,'count'):{...area,count:n});}}>
          {Array.from({length:10},(_,index)=><option key={index+1} value={index+1}>{index+1}</option>)}
        </select>{errors(issues,'area.count')}</label></div>}
      </>}
      {kind==='cylinder'&&<p className="hint">A altura é descritiva; os alvos do gabarito usam a projeção horizontal no mapa.</p>}
      {errors(issues,'area')}
    </fieldset>
    {!preview&&<p className="hint">As dimensões e formas seguem os gabaritos nativos do mapa. O número de áreas não altera a quantidade de alvos das partes da magia.</p>}
  </SpellDetailSection>;
}
export function SpellTargetAreaFields(props:Props) {
  return <><SpellTargetCounts {...props}/><SpellAreaFields {...props}/></>;
}
