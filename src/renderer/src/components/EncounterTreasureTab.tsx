import { TooltipButton } from '../tidy/quadrone/tooltips/TooltipButton';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { EncounterInventoryRow, EncounterInventorySnapshot, TableView } from '../../../shared/ipc';
import { MAX_COINS, MAX_ITEM_QUANTITY, type SavedEncounter } from '../../../shared/protocol';
import { COINS } from '../../../shared/encounter-coins';
import { confirmThen } from '../store/confirm';
import { CoinSplit, EncounterTransfers, type useEncounterAction } from './EncounterManagement';
import { ItemPicker } from './ItemPicker';
import { useCompendiumDropTarget } from './CompendiumSheetDrop';
import { IdentificationControls } from './InventoryIdentificationControls';
import { useInventoryLabels } from './inventory-labels';
import { TidyItemSheet } from '../tidy';
import { toTidyItemSheetData } from './tidy-item';
import { GameIcon } from '../tidy/quadrone/components/GameIcon';
import { ItemsActionBar, TidyItemTable, TidyItemRow, matchesItem, sortItems, useItemTableControls } from '../tidy/quadrone/components/TidyItemTable';
import { SectionAssignmentAction } from '../tidy/quadrone/components/SectionAssignmentAction';
import { TidyMenuButton } from '../tidy/quadrone/context-menu/TidyMenuButton';
import { useTidyContextMenu } from '../tidy/quadrone/context-menu/FloatingContextMenu';
import { currentMenuRow } from '../tidy/quadrone/context-menu/secondary-row-menu';
import { useTidySetting } from '../tidy/quadrone/settings/store';
import { useTabPanelActive } from '../tidy/quadrone/components/TidyPersistentTab';
import { applyCustomSections, appendGlobalSections } from '../tidy/quadrone/features/custom-item-sections';
import { useSheetPins } from '../tidy/quadrone/features/sections-and-columns';
import { groupInventoryCellValue, groupInventoryColumns } from '../tidy/quadrone/sheets/group-inventory';

type Action = ReturnType<typeof useEncounterAction>;
type QuantityDraft = { id: string; revision: number; expected: number; value: string };
const groups = [
  { kind:'weapon', title:'Armas', icon:'weapon' }, { kind:'equipment', title:'Equipamentos', icon:'armor' },
  { kind:'consumable', title:'Consumíveis', icon:'gear' }, { kind:'tool', title:'Ferramentas', icon:'tool' },
  { kind:'container', title:'Recipientes', icon:'gear' }, { kind:'other', title:'Outros itens', icon:'coin' },
];
const iconFor = (row: EncounterInventoryRow) => groups.find(group=>group.kind===row.kind)?.icon ?? 'coin';
const denominations = {cp:'PC',sp:'PP',ep:'PE',gp:'PO',pp:'PL'} as const;
const validQuantity = (raw: string) => /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) && Number(raw) >= 1 && Number(raw) <= MAX_ITEM_QUANTITY;

function useStock(encounter: SavedEncounter, view: TableView) {
  const [loaded,setLoaded] = useState<EncounterInventorySnapshot | null>(null);
  const label = useInventoryLabels(encounter.inventory.items, true);
  const catalogRevision = JSON.stringify([view.state.compendiumPackages?.map(p=>p.revision),Object.values(view.state.content??{}).map(r=>[r.id,r.revision,r.status])]);
  const campaignId = view.state.campaign.id, playerId = view.info.playerId, id = encounter.id, revision = encounter.revision;
  useEffect(()=>{
    let active = true;
    void window.vtt.encounterInventorySnapshot(id).then(result=>{if(active)setLoaded(result.ok?result.value:null);},()=>{if(active)setLoaded(null);});
    return ()=>{active=false;};
  },[id,revision,campaignId,playerId,catalogRevision]);
  const valid = loaded?.encounterId===id && loaded.revision===revision && loaded.campaignId===campaignId && loaded.playerId===playerId;
  const fallback: EncounterInventoryRow[] = encounter.inventory.items.map(entry=>({
    id:entry.instanceId,name:label(entry),quantity:entry.quantity,
    line:{instanceId:entry.instanceId,itemId:entry.itemId,name:label(entry),quantity:entry.quantity,equipped:false,attuned:false,requiresAttunement:false,active:false},
  }));
  return valid ? loaded.items : fallback;
}

export type TreasureDrawer = 'add' | 'distribute' | null;
export function EncounterTreasureTab({ encounter, view, action, blocked, onDirty, drawer, setDrawer, transferItem, setTransferItem }: {
  encounter:SavedEncounter; view:TableView; action:Action; blocked:boolean; onDirty:(dirty:boolean)=>void;
  drawer:TreasureDrawer; setDrawer:React.Dispatch<React.SetStateAction<TreasureDrawer>>;
  transferItem:string|undefined; setTransferItem:(id:string|undefined)=>void;
}) {
  const rows = useStock(encounter,view);
  const active = useTabPanelActive();
  const controls = useItemTableControls(encounter.id,'inventory','encounter',true);
  const {openMenu} = useTidyContextMenu();
  const [menus] = useTidySetting('useContextMenu');
  const pins = useSheetPins('encounter-treasure:'+encounter.id);
  const [pinnedOnly,setPinnedOnly] = useState(false);
  const [reference,setReference] = useState<string|null>(null);
  const [expanded,setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [quantityDraft,setQuantityDraft] = useState<QuantityDraft|null>(null);
  const [moneyDraft,setMoneyDraft] = useState<{revision:number;currency:SavedEncounter['inventory']['currency']}|null>(null);
  const dirty = !!moneyDraft || !!quantityDraft;
  useEffect(()=>{onDirty(dirty);},[dirty,onDirty]);
  const disabled = action.busy || blocked || dirty;
  const dropId = 'encounter-treasure:' + encounter.id;
  const { setNodeRef, isOver } = useCompendiumDropTarget(dropId, {kind:'encounter',id:encounter.id}, !active || disabled);
  const base = { encounterId:encounter.id,expectedRevision:encounter.revision };
  const money = moneyDraft?.currency ?? encounter.inventory.currency;
  const moneyConflict = !!moneyDraft && moneyDraft.revision!==encounter.revision;
  const moneyValid = Object.values(money).every(n=>Number.isSafeInteger(n)&&n>=0&&n<=MAX_COINS);
  const quantityConflict = !!quantityDraft && (quantityDraft.revision!==encounter.revision || !encounter.inventory.items.some(e=>e.instanceId===quantityDraft.id&&e.quantity===quantityDraft.expected));
  const allSections = appendGlobalSections(applyCustomSections(groups.map(group=>({
    key:'inventory:'+group.kind,title:group.title,rows:rows.filter(row=>(row.kind??'other')===group.kind),
  })),'inventory',controls.customSections.assignments,row=>'item:'+row.id),'inventory',controls.emptyGlobalSections,true);
  const sections = controls.orderSections(allSections.map(section=>({...section,rows:sortItems(section.rows.filter(row=>
    (!pinnedOnly||pins.isPinned(row.id))&&matchesItem(controls.search,row.name,section.title,row.rarity??'',row.kind??'')),controls.sort,row=>row.name)})).filter(section=>section.rows.length||(!controls.search.trim()&&!pinnedOnly&&section.rows.length===0&&section.key.startsWith('custom:'))));
  const latest = useRef({rows,revision:encounter.revision,active,disabled});
  useLayoutEffect(()=>{
    latest.current={rows,revision:encounter.revision,active,disabled};
    return ()=>{latest.current={...latest.current,active:false};};
  },[rows,encounter.revision,active,disabled]);
  const current = (row:EncounterInventoryRow,revision:number,mutate=false) => latest.current.active && latest.current.revision===revision &&
    (!mutate||!latest.current.disabled) && currentMenuRow(latest.current.rows,row);
  const openItem = (row:EncounterInventoryRow) => { if(current(row,encounter.revision))setReference(row.id); };
  const togglePin = (row:EncounterInventoryRow) => { if(current(row,encounter.revision))pins.togglePin({id:row.id,label:row.name,kind:'item'}); };
  const transfer = (row:EncounterInventoryRow) => { if(current(row,encounter.revision,true)&&!view.state.combat){setTransferItem(row.id);setDrawer('distribute');} };
  const remove = (row:EncounterInventoryRow) => {
    const revision = encounter.revision;
    if(!current(row,revision,true))return;
    confirmThen({title:'Remover '+row.name+' do saque?',detail:'A entrada inteira será removida deste encontro.',action:'Remover',danger:true},()=>{
      if(current(row,revision,true))void action.run({kind:'encounter.loot.remove',data:{...base,instanceId:row.id}});
    });
  };
  const editQuantity = (row:EncounterInventoryRow) => {
    if(current(row,encounter.revision,true))setQuantityDraft({id:row.id,revision:encounter.revision,expected:row.quantity,value:String(row.quantity)});
  };
  const menu = (row:EncounterInventoryRow,event:Parameters<typeof openMenu>[0]) => {
    if(!menus||!current(row,encounter.revision))return;
    const theme = event.currentTarget instanceof HTMLElement && event.currentTarget.closest('.tidy5e-sheet')?.classList.contains('theme-light') ? 'theme-light' : 'theme-dark';
    openMenu(event,[
      {id:'open',label:'Abrir ficha',icon:'fas fa-eye',group:'common',onSelect:()=>{openItem(row);}},
      {id:'pin',label:pins.isPinned(row.id)?'Desafixar do tesouro':'Fixar no tesouro',icon:'fas fa-thumbtack',group:'common',onSelect:()=>{togglePin(row);}},
      ...(!disabled ? [
        {id:'quantity',label:'Editar quantidade',icon:'fas fa-pen',group:'action' as const,onSelect:()=>{editQuantity(row);}},
        ...(!view.state.combat?[{id:'transfer',label:'Transferir para personagem',icon:'fas fa-arrow-right',group:'action' as const,onSelect:()=>{transfer(row);}}]:[]),
        {id:'remove',label:'Remover',icon:'fas fa-trash',group:'be-careful' as const,danger:true,onSelect:()=>{remove(row);}},
      ]:[]),
    ],theme);
  };
  const pinned = pins.pins.flatMap(pin=>{const row=rows.find(r=>r.id===pin.id);return row&&matchesItem(controls.search,row.name,row.rarity??'')?[row]:[];});
  const shown = reference ? rows.find(row=>row.id===reference) : undefined;
  const referenceItem = shown && toTidyItemSheetData(encounter.id,shown.line,shown.detail,undefined);
  if (referenceItem && !shown.price) delete referenceItem.price;
  const referenceEntry = encounter.inventory.items.find(entry => entry.instanceId === shown?.id);
  if (referenceItem && referenceEntry?.identification?.identified === false) referenceItem.identified = false;
  return <div className="tab-right-column encounter-treasure-tab" ref={setNodeRef} id={'compendium-target:'+dropId} data-compendium-frame="" data-compendium-recipient-kind="encounter" data-compendium-recipient-id={encounter.id} data-compendium-minimized={!active||disabled} data-compendium-over={isOver||undefined}>
    <ItemsActionBar controls={controls} sectionKeys={sections.map(s=>s.key)} configSections={allSections.map(s=>({key:s.key,label:s.title}))} placeholder="Buscar no tesouro" disableCollapse={!!controls.search.trim()} configTab="encounter-inventory">
      <TooltipButton title="Mostrar apenas itens fixados na lista pessoal" type="button" className="button button-secondary" aria-pressed={pinnedOnly} onClick={()=>{setPinnedOnly(v=>!v);}}><i className="fas fa-thumbtack"/> Fixados</TooltipButton>
      <TooltipButton title="Adicionar itens do Compêndio ao estoque do encontro" type="button" className="button button-secondary" aria-expanded={drawer==='add'} disabled={disabled} onClick={()=>{setDrawer(old=>old==='add'?null:'add');}}>Adicionar saque</TooltipButton>
      <TooltipButton title="Transferir itens e moedas para os personagens" type="button" className="button button-secondary" aria-expanded={drawer==='distribute'} onClick={()=>{setDrawer(old=>old==='distribute'?null:'distribute');setTransferItem(undefined);}}>Distribuir saque</TooltipButton>
    </ItemsActionBar>
    <div className="tab-content">
      {action.error&&<p role="alert" className="error">{action.error}</p>}
      {blocked&&<p className="hint">Salve ou descarte as outras alterações antes de editar o saque.</p>}
      {pinned.length>0&&<div className="encounter-treasure-pins" aria-label="Itens fixados">{pinned.map(row=><button type="button" key={row.id} className="button pill" onClick={()=>{openItem(row);}}><i className="fas fa-thumbtack"/> {row.name} ×{row.quantity}</button>)}</div>}
      {drawer==='add'&&<div className="tidy5e-embedded-panel encounter-treasure-drawer"><ItemPicker label="Buscar no compêndio" action="Cadastrar saque" busy={disabled} onAdd={item=>action.run({kind:'encounter.loot.add',data:{...base,...item}})} /></div>}
      {drawer==='distribute'&&<div className="tidy5e-embedded-panel encounter-treasure-drawer">
        <CoinSplit key={encounter.revision} encounter={encounter} view={view} action={action} editing={dirty||blocked} />
        <EncounterTransfers key={transferItem??'general'} encounter={encounter} view={view} action={action} selectedItem={transferItem} disabled={disabled} />
      </div>}
      {quantityDraft&&<form className="encounter-treasure-drawer row" onSubmit={event=>{
        event.preventDefault();if(!quantityConflict&&!blocked&&validQuantity(quantityDraft.value)&&!action.busy)void action.run({kind:'encounter.loot.update',data:{encounterId:encounter.id,expectedRevision:quantityDraft.revision,instanceId:quantityDraft.id,expectedQuantity:quantityDraft.expected,quantity:Number(quantityDraft.value)}}).then(ok=>{if(ok)setQuantityDraft(null);});
      }}><label>Quantidade de {rows.find(r=>r.id===quantityDraft.id)?.name??'item'}<input type="number" min={1} max={MAX_ITEM_QUANTITY} value={quantityDraft.value} onChange={e=>{setQuantityDraft({...quantityDraft,value:e.target.value});}} disabled={quantityConflict||action.busy||blocked}/></label><button type="submit" disabled={quantityConflict||blocked||action.busy||!validQuantity(quantityDraft.value)}>Salvar quantidade</button><button type="button" disabled={action.busy} onClick={()=>{setQuantityDraft(null);}}>Descartar</button>{quantityConflict&&<p role="alert">Saque alterado. Descarte o rascunho.</p>}</form>}
      <div className="tidy-table-container">
        {!sections.length&&<div className="empty-state-container">{rows.length?'Nenhum item corresponde à busca ou aos filtros.':'Nenhum item de saque cadastrado.'}</div>}
        {sections.map(section=><TidyItemTable key={section.key} sectionKey={section.key} title={section.title} rows={section.rows}
          columns={groupInventoryColumns(section.key.split(':').at(-1)??'other',section.rows)} controls={controls} forceOpen={!!controls.search.trim()} actionWidthRems={6}
          renderRow={(row,columns)=>{
            const buttons:Record<string,React.ReactNode> = {
              section:<SectionAssignmentAction controls={controls} id={'item:'+row.id} name={row.name}/>,
              pin:<TooltipButton type="button" className="button button-borderless" title={pins.isPinned(row.id)?'Desafixar':'Fixar'} aria-label={(pins.isPinned(row.id)?'Desafixar ':'Fixar ')+row.name} aria-pressed={pins.isPinned(row.id)} onClick={()=>{togglePin(row);}}><i className="fas fa-thumbtack"/></TooltipButton>,
              transfer:<TooltipButton type="button" className="button button-borderless" aria-label={'Transferir '+row.name} title="Transferir para personagem" disabled={disabled||!!view.state.combat} onClick={()=>{transfer(row);}}><i className="fas fa-arrow-right"/></TooltipButton>,
              menu:<TidyMenuButton className="button button-borderless" tooltip aria-label={'Opções de '+row.name} onClick={event=>{menu(row,event);}}><i className="fas fa-ellipsis-v"/></TidyMenuButton>,
            };
            const keys=controls.actionKeys('inventory',menus?['section','pin','transfer','menu']:['section','pin','transfer']);
            return <TidyItemRow key={row.id} id={row.id} kind={row.kind??'other'} name={row.name} icon={iconFor(row)} {...(row.detail?.image?{image:row.detail.image}:{})}
              subtitle={row.rarity} columns={columns} expanded={expanded.has(row.id)} onExpand={()=>{setExpanded(old=>{const next=new Set(old);if(next.has(row.id))next.delete(row.id);else next.add(row.id);return next;});}} summary={<span>{row.detail?.definition.description ?? ('Quantidade: ' + String(row.quantity))}</span>} onOpen={()=>{openItem(row);}} onContextMenu={event=>{menu(row,event);}}
              cell={key=><span className="font-data-medium">{groupInventoryCellValue(row,key)}</span>}
              actions={keys.map(key=><span key={key}>{buttons[key]}</span>)} actionWidthRems={6}/>;
          }}/>)}
      </div>
    </div>
    <form className="sheet-footer flexrow inventory-footer footer-pinned encounter-coins-footer" onSubmit={event=>{
      event.preventDefault();if(moneyDraft&&!moneyConflict&&!blocked&&!action.busy&&moneyValid)void action.run({kind:'encounter.loot.currency',data:{encounterId:encounter.id,expectedRevision:moneyDraft.revision,currency:money}}).then(ok=>{if(ok)setMoneyDraft(null);});
    }}>
      <div className="currency-container flexrow flex1">
        {[...COINS].reverse().map(coin=><label key={coin} className="input-group"><GameIcon name="coin" className={'currency '+coin}/><input type="number" className={'currency-item uninput currency-'+coin} aria-label={coin.toUpperCase()} min={0} max={MAX_COINS} value={Number.isNaN(money[coin])?'':money[coin]} disabled={action.busy||moneyConflict||blocked||!!quantityDraft} onChange={e=>{setMoneyDraft({revision:moneyDraft?.revision??encounter.revision,currency:{...money,[coin]:e.target.valueAsNumber}});}}/><span className={'denomination '+coin}>{denominations[coin]}</span></label>)}
      </div>
      <button type="submit" disabled={!moneyDraft||moneyConflict||blocked||action.busy||!moneyValid}>Salvar moedas</button>
      {moneyDraft&&<button type="button" disabled={action.busy} onClick={()=>{setMoneyDraft(null);}}>Descartar</button>}
      {moneyConflict&&<p role="alert">Saque alterado; descarte o rascunho.</p>}
    </form>
    {active&&referenceItem&&createPortal(<TidyItemSheet key={referenceItem.id} item={referenceItem} canEdit={false} canCustomizeCopy={!!referenceEntry && referenceEntry.identification?.identified !== false} instanceDetails={referenceEntry && <IdentificationControls entry={referenceEntry} holder={{kind:'encounter',id:encounter.id,revision:encounter.revision}} disabled={disabled}/>} onClose={()=>{setReference(null);}}/>,document.body)}
  </div>;
}
