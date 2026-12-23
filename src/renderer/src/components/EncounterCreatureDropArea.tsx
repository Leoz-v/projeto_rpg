import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EncounterBlueprintSchema, MAX_COMBATANTS, WORLD_UNITS_PER_CELL, type Point, type SavedEncounter } from '../../../shared/protocol';
import type { useEncounterAction } from './EncounterManagement';
import type { CompendiumCreatureDrag } from './map-drag';
import { useTabPanelActive } from '../tidy/quadrone/components/TidyPersistentTab';
import { addEncounterEnemy, blankEncounterVariant, editableEncounterBlueprint, encounterVariantTotal } from './encounter-blueprint-draft';
import { useEncounterCreatureDrag } from './use-encounter-creature-drag';

type Drop = { encounterId:string;revision:number;creature:CompendiumCreatureDrag;variantName:string };
type Action = ReturnType<typeof useEncounterAction>;

/** Outside edit mode a confirmed drop saves a composition revision, never a map
 * token. Inside edit mode the editor itself stages the same drag in its draft. */
export function EncounterCreatureDropArea({children,encounter,preferredVariant,enabled,action,onApplied}:{
  children:ReactNode;encounter:SavedEncounter|undefined;preferredVariant?:string;enabled:boolean;action:Action;
  onApplied:(variant:string)=>void;
}) {
  const active=useTabPanelActive();
  const [drop,setDrop]=useState<Drop|null>(null);
  const canDrop=enabled&&!!encounter&&!action.busy&&!drop;
  const drag=useEncounterCreatureDrag(canDrop,creature=>{
    if(encounter)setDrop({encounterId:encounter.id,revision:encounter.revision,creature,variantName:preferredVariant??encounter.blueprint?.variants[0]?.name??'Normal'});
  });
  return <div className="encounter-creature-drop-area" data-encounter-creature-over={drag.over||undefined} {...drag.handlers}>
    {enabled&&encounter&&<p className="hint encounter-drop-hint"><i className="fas fa-hand-pointer" aria-hidden="true"/> Arraste uma criatura do Compêndio para preparar a composição deste encontro.</p>}
    {children}
    {drop&&<CreatureDropDialog drop={drop} encounter={encounter} enabled={enabled&&active} action={action}
      onClose={()=>{setDrop(null);}} onApplied={name=>{setDrop(null);onApplied(name);}}/>}
  </div>;
}

function CreatureDropDialog({drop,encounter,enabled,action,onClose,onApplied}:{
  drop:Drop;encounter:SavedEncounter|undefined;enabled:boolean;action:Action;onClose:()=>void;onApplied:(name:string)=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const pending=useRef(false);
  const [variantName,setVariantName]=useState(drop.variantName);
  const [quantity,setQuantity]=useState(1);
  const [offsets,setOffsets]=useState<Record<number,Partial<Point>>>({});
  const [confirmed,setConfirmed]=useState(false);
  useEffect(()=>{const node=dialog.current;node?.showModal();return ()=>{node?.close();};},[]);
  const source=encounter?.blueprint??{variants:[blankEncounterVariant()]};
  const variants=editableEncounterBlueprint(source).variants;
  const index=variants.findIndex(v=>v.name===variantName);
  const variant=variants[index];
  const free=variant?MAX_COMBATANTS-encounterVariantTotal(variant):0;
  const validQuantity=Number.isSafeInteger(quantity)&&quantity>0&&quantity<=free;
  const expanded=variant&&validQuantity?addEncounterEnemy(variant,drop.creature.monsterId,quantity):undefined;
  const added=expanded&&variant&&expanded!==variant?expanded.enemies.flatMap((row,i)=>row.positions.slice(variant.enemies[i]?.positions.length??0).map((point,j)=>({row:i,slot:(variant.enemies[i]?.positions.length??0)+j,point}))):[];
  const positions=added.map(({point},i)=>({...point,...offsets[i]}));
  const newVariant=expanded&&{...expanded,enemies:expanded.enemies.map((row,i)=>({...row,positions:row.positions.map((point,j)=>{
    const found=added.findIndex(a=>a.row===i&&a.slot===j);
    return found<0?point:positions[found]??point;
  })}))};
  const parsed=newVariant&&variant&&newVariant!==variant&&added.length===quantity?EncounterBlueprintSchema.safeParse({variants:variants.map((v,i)=>i===index?newVariant:v)}):undefined;
  const original=source.variants[index];
  const resetsPrepared=!!(original?.rolledQuantities||original?.preparedHp?.length||original?.combatPlan?.members.length);
  const stale=!enabled||encounter?.id!==drop.encounterId||encounter.revision!==drop.revision;
  const canSave=!stale&&!action.busy&&!confirmed&&parsed?.success===true;
  async function save(){
    if(!canSave||pending.current||!variant)return;
    pending.current=true;
    try {
      if(await action.run({kind:'encounter.blueprint.save',data:{encounterId:drop.encounterId,expectedRevision:drop.revision,blueprint:parsed.data}})){
        setConfirmed(true);onApplied(variant.name);
      }
    } finally {pending.current=false;}
  }
  return <dialog ref={dialog} aria-label="Adicionar criatura ao encontro" className="encounter-creature-dialog" onCancel={event=>{event.preventDefault();if(!pending.current)onClose();}}>
    <form className="stack" onSubmit={event=>{event.preventDefault();void save();}}>
      <h3>{drop.creature.name} · {encounter?.name??'Encontro indisponível'}</h3>
      <p>Adicione à composição salva, sem criar tokens no mapa.</p>
      {stale&&<p role="alert">O encontro ou a edição mudou. Cancele e arraste novamente.</p>}
      <label>Variante<select value={variantName} disabled={stale||action.busy} onChange={e=>{setVariantName(e.target.value);setQuantity(1);setOffsets({});}}>
        {variants.map(v=><option key={v.name}>{v.name}</option>)}
      </select></label>
      <label>Quantidade<input type="number" min={1} max={free} value={Number.isNaN(quantity)?'':quantity} disabled={stale||action.busy||free===0} onChange={e=>{setQuantity(e.target.valueAsNumber);setOffsets({});}} required/></label>
      <small>{free} posições disponíveis na variante.</small>
      {!!positions.length&&<details open><summary>Posições propostas (células)</summary><div className="encounter-position-grid">
        {positions.map((point,i)=><div key={i}><span>{i+1}</span>{(['x','y'] as const).map(axis=><label key={axis}>{axis.toUpperCase()} <input type="number" step="1" aria-label={'Criatura '+String(i+1)+' posição '+axis.toUpperCase()} disabled={stale||action.busy} required value={Number.isNaN(point[axis])?'':point[axis]/WORLD_UNITS_PER_CELL}
          onChange={e=>{const n=e.target.valueAsNumber;setOffsets(old=>({...old,[i]:{...old[i],[axis]:Math.round(n*WORLD_UNITS_PER_CELL)}}));}}/></label>)}</div>)}
      </div></details>}
      {resetsPrepared&&<p className="hint">Alterar esta composição invalida as quantidades, PV e iniciativas pré-rolados desta variante. Os eventos e outras variantes são preservados.</p>}
      {parsed&&!parsed.success&&<p role="alert">Revise as posições e a quantidade da criatura.</p>}
      {action.error&&<p className="error" role="alert">{action.error}</p>}
      <div className="row"><button type="button" className="secondary" disabled={action.busy} onClick={onClose}>Cancelar</button><button type="submit" disabled={!canSave}>Adicionar à composição</button></div>
    </form>
  </dialog>;
}
