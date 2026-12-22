import { confirmAction, confirmThen } from '../../../../store/confirm';
import { ActivityFormField, ActivitySplitGroup } from './ActivityFormField';
import type { TidyAdvancementConfiguration as Config, TidyAdvancementSpellConfiguration as Spell } from '../../host-api';
import { ABILITIES, DIE_STEPS } from './activity-roll-configuration';
import { CREATURE_SIZES, DISTANCE_UNITS } from './activity-special-configuration';
import { defaultAdvancementConfiguration, SCALE_TYPES, TRAIT_MODES, SPELL_METHODS, USAGE_PERIODS, uniqueLevels, nextAdvancementLevel, validAdvancementReferences, validScaleRow } from './advancement-configuration';
function Field({ label, value, change, top = false }: { label: string; top?: boolean; value: string | undefined; change: (v: string) => void }) {
  return <ActivityFormField label={label} top={top}><input value={value ?? ''} onChange={e => change(e.target.value)} /></ActivityFormField>;
}
function Num({ label, value, change, min = 0, max, top = false }: {label: string; top?: boolean; value: number | undefined; change: (n: number | undefined) => void; min?: number; max?: number}) {
  return <ActivityFormField label={label} top={top}><input type="number" min={min} max={max} step={1} value={Number.isFinite(value) ? value : ''} onChange={e => change(e.target.value === '' ? undefined : Number(e.target.value))} /></ActivityFormField>;
}
function Select({ label, value, options, change, required = false, top = false }: {label: string; top?: boolean; value: string | undefined; options: Readonly<Record<string,string>>; change: (s: string) => void; required?: boolean}) {
  return <ActivityFormField label={label} top={top}><select value={value ?? ''} onChange={e => change(e.target.value)}>
    {!required && <option value="">Não configurado</option>}
    {value && !Object.hasOwn(options,value) && <option value={value} disabled>{value} (importado)</option>}
    {Object.entries(options).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
  </select></ActivityFormField>;
}
function Multi({label,values,options,change}: {label:string;values:readonly string[];options:Readonly<Record<string,string>>;change:(ids:string[])=>void}) {
  const choices = [...Object.entries(options), ...[...new Set(values)].filter(id => !Object.hasOwn(options, id)).map(id => [id, id + ' (importado)'] as const)];
  return <div className="form-group stacked checkbox-grid" role="group" aria-label={label}>
    <span className="font-label-medium">{label}</span>
    <div className="form-fields">{choices.map(([id, name]) => <label key={id} className="checkbox">
      <input type="checkbox" checked={values.includes(id)} onChange={event => change(event.target.checked ? [...values, id] : values.filter(value => value !== id))} />
      {name}
    </label>)}</div>
  </div>;
}
function Flag({label,value,change}:{label:string;value:boolean|undefined;change:(b:boolean)=>void}) {return <label><input type="checkbox" checked={value??false} onChange={e=>change(e.target.checked)}/> {label}</label>;}
function set<T extends object,K extends keyof T>(row:T,key:K,value:T[K]):T {const next={...row};if(value===undefined||value==='')delete next[key];else next[key]=value;return next;}
function IDs({label,values,change}:{label:string;values:readonly string[];change:(ids:string[])=>void}) {
  return <fieldset>
    <legend><div className="legend-with-button"><span>{label} (IDs do Host)</span>
      <button type="button" className="button button-borderless" onClick={()=>change([...values,''])}><i className="fas fa-plus" aria-hidden="true"/> Adicionar {label.toLowerCase()}</button>
    </div></legend>
    {values.length === 0 && <div className="empty">Nenhuma referência declarada.</div>}
    {values.map((id,i)=><div className="flexrow" key={i}>
      <Field label={label+' '+(i+1)} value={id} change={v=>change(values.map((x,j)=>i===j?v:x))}/>
      <button type="button" className="button button-borderless" aria-label={'Remover '+label.toLowerCase()+' '+(i+1)} onClick={()=>change(values.filter((_,j)=>i!==j))}>Remover</button>
    </div>)}
    {!validAdvancementReferences(values) && <p role="alert">Use IDs não vazios, únicos e com até 256 caracteres.</p>}
  </fieldset>;
}
function SpellFields({value,change}:{value:Spell|undefined;change:(s:Spell|undefined)=>void}) {
  if(!value)return <button type="button" className="button button-borderless" onClick={()=>change({})}>Configurar magia concedida</button>;
  return <fieldset className="flexcol"><legend>Magia concedida</legend>
    <Multi label="Atributos de conjuração" values={value.abilities??[]} options={ABILITIES} change={abilities=>change({...value,abilities})}/>
    <ActivitySplitGroup label="Conjuração e preparação">
      <Select label="Método" top value={value.method} options={SPELL_METHODS} change={method=>change(set(value,'method',method))}/>
      <Select label="Preparação" top value={value.prepared===undefined?'':String(value.prepared)} options={{'0':'Não preparada','1':'Preparada','2':'Sempre preparada'}} change={n=>change(set(value,'prepared',n===''?undefined:Number(n)))}/>
    </ActivitySplitGroup>
    <fieldset><legend>Usos declarados</legend>
      {value.uses ? <>
        <ActivitySplitGroup label="Limite e recuperação">
          <Field label="Máximo de usos (fórmula)" top value={value.uses.max} change={max=>{if(value.uses)change({...value,uses:{...value.uses,max}})}}/>
          <Select label="Recuperação" top value={value.uses.per} options={USAGE_PERIODS} required change={per=>{if(value.uses)change({...value,uses:{...value.uses,per}})}}/>
        </ActivitySplitGroup>
        <Flag label="Exigir espaço de magia" value={value.uses.requireSlot} change={requireSlot=>{if(value.uses)change({...value,uses:{...value.uses,requireSlot}})}}/>
        <button type="button" className="button button-borderless" onClick={()=>change(set(value,'uses',undefined))}>Remover usos declarados</button>
      </> : <button type="button" className="button button-borderless" onClick={()=>change({...value,uses:{max:'1',per:'lr'}})}>Adicionar usos</button>}
      <p className="hint">O limite e a recuperação são declarações; o Host controla o consumo efetivo.</p>
    </fieldset>
    <button type="button" className="button button-borderless" onClick={()=>{confirmThen({ title: 'Remover a configuração de magia concedida?', action: 'Remover', danger: true },()=>change(undefined))}}>Remover configuração de magia</button>
  </fieldset>;
}
export function AdvancementConfigurationFields({type,value,onChange}:{type:string;value:Config|undefined;onChange:(c:Config|undefined)=>void}) {
  const initial=defaultAdvancementConfiguration(type);
  if(!initial)return null;
  const v=value?.kind===type?value:undefined;
  if(!v)return <button type="button" className="button button-borderless" onClick={()=>onChange(initial)}>Configurar progressão</button>;
  const heading: Record<Config['kind'], string> = {
    AbilityScoreImprovement: 'Aumento de atributos', ItemChoice: 'Escolhas de itens', ItemGrant: 'Concessão de itens',
    ModifyItem: 'Modificação de itens', ScaleValue: 'Valor escalonado', Size: 'Tamanho',
    Subclass: 'Subclasse', Trait: 'Traços',
  };
  return <fieldset className="flexcol"><legend>{heading[v.kind]}</legend>
    {v.kind==='AbilityScoreImprovement'&&<>
      <ActivitySplitGroup label="Limites de atributo">
        <Num label="Pontos disponíveis" top value={v.points} change={n=>onChange({...v,points:n??NaN})}/>
        <Num label="Limite por atributo" top min={1} value={v.cap} change={n=>onChange({...v,cap:n??NaN})}/>
        <Num label="Máximo de atributo" top min={1} value={v.max} change={n=>onChange(set(v,'max',n))}/>
      </ActivitySplitGroup>
      <fieldset><legend>Aumentos fixos</legend>
        {Object.entries(ABILITIES).map(([id,label])=><Num key={id} label={'Aumento fixo: '+label} min={-20} value={v.fixed?.[id]} change={n=>{const fixed={...v.fixed};if(n===undefined)delete fixed[id];else fixed[id]=n;onChange({...v,fixed})}}/>)}
        {Object.entries(v.fixed ?? {}).filter(([id]) => !Object.hasOwn(ABILITIES, id)).map(([id, value]) => <div key={id} className="flexrow">
          <span>{id} (importado): {value}</span>
          <button type="button" className="button button-borderless" onClick={() => { const fixed = {...v.fixed}; delete fixed[id]; onChange({...v,fixed}); }}>Remover {id}</button>
        </div>)}
      </fieldset>
      <Multi label="Atributos bloqueados" values={v.locked??[]} options={ABILITIES} change={locked=>onChange({...v,locked})}/>
      <Field label="Talento recomendado (ID)" value={v.recommendation} change={id=>onChange(set(v,'recommendation',id))}/>
    </>}
    {v.kind==='ItemChoice'&&<>
      <Flag label="Permitir outras opções" value={v.allowDrops} change={allowDrops=>onChange({...v,allowDrops})}/>
      <Field label="Tipo de item (ID)" value={v.itemType} change={id=>onChange(set(v,'itemType',id))}/>
      <IDs label="Opção de item" values={v.pool} change={pool=>onChange({...v,pool})}/>
      <fieldset>
        <legend><div className="legend-with-button"><span>Escolhas por nível</span>
          <button type="button" className="button button-borderless" disabled={nextAdvancementLevel(v.choices) === undefined} onClick={()=>{const level=nextAdvancementLevel(v.choices);if(level!==undefined)onChange({...v,choices:[...v.choices,{level,count:1}]})}}><i className="fas fa-plus" aria-hidden="true"/> Adicionar escolha por nível</button>
        </div></legend>
        {v.choices.length === 0 && <div className="empty">Nenhuma escolha declarada.</div>}
        {!uniqueLevels(v.choices) && <p role="alert">Use níveis inteiros únicos entre 0 e 20.</p>}
        {v.choices.map((row,i)=><fieldset className="card flexcol" key={i}><legend>Escolha {i+1}</legend>
          <ActivitySplitGroup label="Nível e quantidade">
            <Num label="Nível" top max={20} value={row.level} change={n=>onChange({...v,choices:v.choices.map((x,j)=>i===j?{...row,level:n??NaN}:x)})}/>
            <Num label="Quantidade" top value={row.count} change={n=>onChange({...v,choices:v.choices.map((x,j)=>i===j?{...row,count:n??NaN}:x)})}/>
          </ActivitySplitGroup>
          <Flag label="Substituição" value={row.replacement} change={replacement=>onChange({...v,choices:v.choices.map((x,j)=>i===j?{...row,replacement}:x)})}/>
          <button type="button" className="button button-borderless" onClick={()=>onChange({...v,choices:v.choices.filter((_,j)=>i!==j)})}>Remover escolha</button>
        </fieldset>)}
      </fieldset>
      <fieldset><legend>Restrições de escolha</legend>
        <ActivitySplitGroup label="Nível e subtipo">
          <Field label="Restrição de nível (expressão)" top value={v.restriction?.level} change={level=>onChange({...v,restriction:set({...v.restriction},'level',level)})}/>
          <Field label="Subtipo (ID)" top value={v.restriction?.subtype} change={subtype=>onChange({...v,restriction:set({...v.restriction},'subtype',subtype)})}/>
        </ActivitySplitGroup>
        <IDs label="Lista de magia" values={v.restriction?.lists??[]} change={lists=>onChange({...v,restriction:{...v.restriction,lists}})}/>
        <IDs label="Escola" values={v.restriction?.schools??[]} change={schools=>onChange({...v,restriction:{...v.restriction,schools}})}/>
      </fieldset>
    </>}
    {v.kind==='ItemGrant'&&<>
      <Flag label="Concessão opcional" value={v.optional} change={optional=>onChange({...v,optional})}/>
      <fieldset>
        <legend><div className="legend-with-button"><span>Itens concedidos</span>
          <button type="button" className="button button-borderless" onClick={()=>onChange({...v,items:[...v.items,{itemId:''}]})}><i className="fas fa-plus" aria-hidden="true"/> Adicionar item concedido</button>
        </div></legend>
        {v.items.length === 0 && <div className="empty">Nenhum item declarado.</div>}
        {!validAdvancementReferences(v.items.map(row=>row.itemId)) && <p role="alert">Use IDs de itens não vazios, únicos e com até 256 caracteres.</p>}
        {v.items.map((row,i)=><fieldset className="card flexcol" key={i}><legend>Item {i+1}</legend>
          <Field label="Item concedido (ID do Host)" value={row.itemId} change={itemId=>onChange({...v,items:v.items.map((x,j)=>i===j?{...row,itemId}:x)})}/>
          <Flag label="Item opcional" value={row.optional} change={optional=>onChange({...v,items:v.items.map((x,j)=>i===j?{...row,optional}:x)})}/>
          <button type="button" className="button button-borderless" aria-label={'Remover item '+(i+1)} onClick={()=>onChange({...v,items:v.items.filter((_,j)=>i!==j)})}>Remover item</button>
        </fieldset>)}
      </fieldset>
    </>}
    {(v.kind==='ItemChoice'||v.kind==='ItemGrant')&&<SpellFields value={v.spell} change={spell=>onChange(set(v,'spell',spell))}/>}
    {v.kind==='ModifyItem'&&<fieldset>
      <legend><div className="legend-with-button"><span>Modificações por efeito</span>
        <button type="button" className="button button-borderless" onClick={()=>onChange({...v,changes:[...v.changes,{id:crypto.randomUUID(),effectId:'',identifiers:[]}]})}><i className="fas fa-plus" aria-hidden="true"/> Adicionar modificação</button>
      </div></legend>
      {v.changes.length === 0 && <div className="empty">Nenhuma modificação declarada.</div>}
      {v.changes.map((row,i)=><fieldset className="card flexcol" key={row.id}><legend>Modificação {i+1}</legend>
        <Field label="Efeito de modificação (ID do Host)" value={row.effectId} change={effectId=>onChange({...v,changes:v.changes.map((x,j)=>i===j?{...row,effectId}:x)})}/>
        {!validAdvancementReferences([row.effectId]) && <p role="alert">Informe um ID de efeito válido.</p>}
        <IDs label="Identificador de item" values={row.identifiers} change={identifiers=>onChange({...v,changes:v.changes.map((x,j)=>i===j?{...row,identifiers}:x)})}/>
        {row.identifiers.length === 0 && <p role="alert">Informe pelo menos um identificador de item.</p>}
        <button type="button" className="button button-borderless" onClick={()=>onChange({...v,changes:v.changes.filter((_,j)=>i!==j)})}>Remover modificação</button>
      </fieldset>)}
    </fieldset>}
    {v.kind==='ScaleValue'&&<>
      <Field label="Identificador da escala" value={v.identifier} change={identifier=>onChange({...v,identifier})}/>
      <Select label="Tipo da escala" value={v.valueType} options={SCALE_TYPES} required change={async id=>{if(!Object.hasOwn(SCALE_TYPES,id)||id===v.valueType)return;if(v.scale.length&&!(await confirmAction({ title: 'Alterar o tipo da escala?', detail: 'Os valores já preenchidos serão limpos.', action: 'Alterar tipo', danger: true })))return;const next={...v,valueType:id as typeof v.valueType,scale:[]};if(id==='distance')next.units='ft';else delete next.units;onChange(next)}}/>
      {v.valueType==='distance'&&<Select label="Unidades" value={v.units} options={DISTANCE_UNITS} required change={units=>onChange({...v,units})}/>}
      <fieldset>
        <legend><div className="legend-with-button"><span>Valores por nível</span>
          <button type="button" className="button button-borderless" disabled={nextAdvancementLevel(v.scale,1)===undefined} onClick={()=>{const level=nextAdvancementLevel(v.scale,1);if(level!==undefined)onChange({...v,scale:[...v.scale,{level,value:v.valueType==='string'?'':'1',...(v.valueType==='dice'?{faces:6}:{}),...(v.valueType==='usage'?{period:'lr'}:{})}]})}}><i className="fas fa-plus" aria-hidden="true"/> Adicionar nível</button>
        </div></legend>
        {v.scale.length === 0 && <div className="empty">Nenhum valor declarado.</div>}
        {!uniqueLevels(v.scale,1) && <p role="alert">Use níveis inteiros únicos entre 1 e 20.</p>}
        {v.scale.map((row,i)=><fieldset className="card flexcol" key={i}>
          <legend>Valor {i+1}</legend>
          <ActivitySplitGroup label="Nível e valor">
            <Num label="Nível" top min={1} max={20} value={row.level} change={n=>onChange({...v,scale:v.scale.map((x,j)=>i===j?{...row,level:n??NaN}:x)})}/>
            <Field label={v.valueType==='dice'?'Quantidade de dados':'Valor'} top value={row.value} change={value=>onChange({...v,scale:v.scale.map((x,j)=>i===j?{...row,value}:x)})}/>
            {v.valueType==='dice'&&<Select label="Faces" top value={row.faces===undefined?'':String(row.faces)} options={Object.fromEntries(DIE_STEPS.map(n=>[String(n),'d'+n]))} change={faces=>onChange({...v,scale:v.scale.map((x,j)=>i===j?set(row,'faces',faces===''?undefined:Number(faces)):x)})}/>}
            {v.valueType==='usage'&&<Select label="Período" top value={row.period} options={USAGE_PERIODS} change={period=>onChange({...v,scale:v.scale.map((x,j)=>i===j?set(row,'period',period):x)})}/>}
          </ActivitySplitGroup>
          {!validScaleRow(v.valueType,row) && <p role="alert">Revise o valor e os campos exigidos pelo tipo da escala.</p>}
          {((v.valueType!=='dice' && row.faces!==undefined) || (v.valueType!=='usage' && row.period!==undefined)) && <button type="button" className="button button-borderless" onClick={()=>{const next={...row};if(v.valueType!=='dice')delete next.faces;if(v.valueType!=='usage')delete next.period;onChange({...v,scale:v.scale.map((x,j)=>i===j?next:x)})}}>Remover campos importados incompatíveis</button>}
          <button type="button" className="button button-borderless" onClick={()=>onChange({...v,scale:v.scale.filter((_,j)=>i!==j)})}>Remover nível</button>
        </fieldset>)}
      </fieldset>
    </>}
    {v.kind==='Size'&&<>
      <Multi label="Tamanhos permitidos" values={v.sizes} options={CREATURE_SIZES} change={sizes=>onChange({...v,sizes})}/>
      {v.sizes.length === 0 && <p role="alert">Selecione pelo menos um tamanho.</p>}
    </>}
    {v.kind==='Subclass'&&<>
      <Field label="Subclasse sugerida (ID do Host)" value={v.suggested} change={id=>onChange(set(v,'suggested',id))}/>
      <Flag label="Subclasse obrigatória" value={v.fixed} change={fixed=>onChange({...v,fixed})}/>
      {v.fixed && !v.suggested?.trim() && <p role="alert">Informe o ID da subclasse obrigatória.</p>}
    </>}
    {v.kind==='Trait'&&<>
      <Select label="Modo" value={v.mode} options={TRAIT_MODES} required change={mode=>onChange({...v,mode})}/>
      <Flag label="Permitir substituições" value={v.allowReplacements} change={allowReplacements=>onChange({...v,allowReplacements})}/>
      <IDs label="Traço concedido" values={v.grants} change={grants=>onChange({...v,grants})}/>
      <fieldset>
        <legend><div className="legend-with-button"><span>Escolhas de traços</span>
          <button type="button" className="button button-borderless" onClick={()=>onChange({...v,choices:[...v.choices,{count:1,pool:[]}]})}><i className="fas fa-plus" aria-hidden="true"/> Adicionar escolha de traço</button>
        </div></legend>
        {v.choices.length === 0 && <div className="empty">Nenhuma escolha de traço declarada.</div>}
        {v.choices.map((row,i)=><fieldset className="card flexcol" key={i}><legend>Escolha {i+1}</legend>
          <Num label="Quantidade" min={1} value={row.count} change={n=>onChange({...v,choices:v.choices.map((x,j)=>i===j?{...row,count:n??NaN}:x)})}/>
          {(!Number.isSafeInteger(row.count)||row.count<1) && <p role="alert">A quantidade deve ser um inteiro positivo.</p>}
          <IDs label="Opção de traço" values={row.pool} change={pool=>onChange({...v,choices:v.choices.map((x,j)=>i===j?{...row,pool}:x)})}/>
          {row.pool.length === 0 && <p role="alert">Informe pelo menos uma opção de traço.</p>}
          <button type="button" className="button button-borderless" onClick={()=>onChange({...v,choices:v.choices.filter((_,j)=>i!==j)})}>Remover escolha</button>
        </fieldset>)}
      </fieldset>
    </>}
    <button type="button" className="button button-borderless" onClick={()=>{confirmThen({ title: 'Limpar a configuração declarada desta progressão?', action: 'Limpar', danger: true },()=>onChange(undefined))}}>Limpar configuração declarada</button>
  </fieldset>;
}
