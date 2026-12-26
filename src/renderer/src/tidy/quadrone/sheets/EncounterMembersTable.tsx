import { TooltipButton } from '../tooltips/TooltipButton';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { TidyMenuButton } from '../context-menu/TidyMenuButton';
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { TidyEncounterMember, TidyEncounterSheetData } from '../host-api';
import type { EncounterMemberActions } from './TidyEncounterSheet';
import type { MenuEvent } from '../context-menu/FloatingContextMenu';
import { rowMenuKeyboard } from '../context-menu/secondary-row-menu';
import { SecondaryActorPortrait } from './SecondaryActorPortrait';
import { ItemsActionBar, TidyItemTable, matchesItem, sortItems, useItemTableControls, type ItemColumn } from '../components/TidyItemTable';
import { SectionAssignmentAction } from '../components/SectionAssignmentAction';
import { appendGlobalSections, applyCustomSections } from '../features/custom-item-sections';
import { useSheetPins } from '../features/sections-and-columns';

const columns: readonly ItemColumn[] = [
  {key:'quantity',label:'Qtd',tooltip:'Quantidade de criaturas; modelos variáveis mostram a faixa ou o total pré-rolado.',widthRems:3,priority:500},
  {key:'cr',label:'ND',tooltip:'Nível de desafio publicado da criatura.',widthRems:2.5,priority:300},
  {key:'vitals',label:'CA / PV',tooltip:'Classe de Armadura e Pontos de Vida; use os valores conhecidos do token ou do modelo.',widthRems:5,priority:600},
  {key:'xp',label:'XP',tooltip:'XP publicado por criatura multiplicado pela quantidade; não é XP concedido.',widthRems:3.8,priority:200},
  {key:'qtyFormulaColumn',label:'Fórmula',tooltip:'Expressão de dados usada para sortear a quantidade da criatura.',widthRems:4,priority:100},
];
const width=(n:number)=>({'--tidy-table-column-width':n+'rem'} as CSSProperties);
const memberKey=(m:TidyEncounterMember)=>m.planned?m.id+':'+(m.monsterId??''):m.id;
function formatCr(cr:number){return cr===0.125?'1/8':cr===0.25?'1/4':cr===0.5?'1/2':String(cr);}
const qty=(m:TidyEncounterMember)=>'×'+(m.minQuantity!==undefined&&m.minQuantity!==m.quantity?m.minQuantity+'–':'')+m.quantity;
function vitals(m:TidyEncounterMember) {
  return <><span>{m.ac??'—'} / {m.hpSummary??(m.hp?String(m.hp.value)+'/'+String(m.hp.max):'—')}</span>
    {!m.planned&&m.hp&&<span className="encounter-row-hp-meter" role="meter" aria-label={'PV de '+m.name} aria-valuemin={0} aria-valuemax={m.hp.max} aria-valuenow={m.hp.value}><b style={{width:String(100*Math.max(0,Math.min(1,m.hp.value/Math.max(1,m.hp.max))))+'%'}}/></span>}</>;
}

/** Tidy's native member table, using the same local preference controller as inventory.
 * Sorting, pinning and assigning a custom section never alter the encounter or combat order. */
export function EncounterMembersTable({encounter,isGm,unlocked=false,menusEnabled,memberActions,onOpenMember,onEmphasized,onMenu}:{
  encounter:TidyEncounterSheetData;isGm:boolean;unlocked?:boolean;menusEnabled:boolean;
  memberActions?: (member:TidyEncounterMember)=>EncounterMemberActions;
  onOpenMember?: (id:string)=>void;
  onEmphasized:(id:string|undefined)=>void;
  onMenu:(m:TidyEncounterMember,event:MenuEvent)=>void;
}) {
  const canConfigure=isGm&&unlocked;
  const controls=useItemTableControls(encounter.id,'members','encounter',canConfigure);
  const pins=useSheetPins('encounter-members:'+encounter.id);
  const [pinnedOnly,setPinnedOnly]=useState(false);
  const all=appendGlobalSections(applyCustomSections([{key:'member:creatures',title:'Criaturas',rows:[...encounter.members]}],'member',controls.customSections.assignments,m=>'member:'+memberKey(m)),'member',controls.emptyGlobalSections,canConfigure);
  const full=all.some(section=>section.key==='member:creatures')?all:[{key:'member:creatures',title:'Criaturas',rows:[]},...all];
  const matches=(m:TidyEncounterMember)=>matchesItem(controls.search,m.name,m.subtitle??'',m.creatureType??'',m.quantityFormula??'')&&(!pinnedOnly||pins.isPinned(memberKey(m)));
  const sections=controls.orderSections(full.map(section=>({...section,rows:sortItems(section.rows.filter(matches),controls.sort,m=>m.name)}))
    .filter(section=>section.rows.length||(!controls.search.trim()&&!pinnedOnly&&(!encounter.members.length||section.key.startsWith('custom:')))));
  const togglePin=(m:TidyEncounterMember)=>pins.togglePin({id:memberKey(m),kind:'custom',label:m.name});
  const open=(m:TidyEncounterMember)=>{const f=memberActions?.(m).open;if(f)f();else if(!m.planned)onOpenMember?.(m.id);};
  const pinRows=pins.pins.flatMap(pin=>{const m=encounter.members.find(m=>memberKey(m)===pin.id);return m?[m]:[];});
  const shownColumns=columns.filter(c=>c.key!=='qtyFormulaColumn'||encounter.members.some(m=>m.quantityFormula));
  const vitalDetails=(m:TidyEncounterMember)=>[m.ac!=null?'CA: '+String(m.ac):'CA não informada',
    'PV: '+(m.hpSummary??(m.hp?String(m.hp.value)+'/'+String(m.hp.max):'não informados')),m.hpFormula? 'Fórmula de PV: '+m.hpFormula:undefined,m.hpTooltip].filter(Boolean).join(' · ');
  const vitalCell=(m:TidyEncounterMember,className:string,column?:ItemColumn)=> {
    const detail=vitalDetails(m);
    return <TidyTooltip key={column?.key} content={detail} accessibleDescription={detail} renderTrigger={trigger=><span {...trigger}
      className={className} data-tidy-column-key={column?.key} style={column?width(column.widthRems):undefined}>{vitals(m)}</span>}/>;
  };
  const cell=(m:TidyEncounterMember,c:ItemColumn)=>{
    const value=c.key==='quantity'?qty(m):c.key==='cr'?(m.crKnown===false?'—':formatCr(m.cr)):c.key==='xp'?(m.xpKnown===false?'—':(m.xp*m.quantity).toLocaleString('pt-BR')+' XP'):c.key==='qtyFormulaColumn'?(m.quantityFormula??'—'):vitals(m);
    const cls=c.key==='quantity'?'secondary-quantity-column':c.key==='vitals'?'encounter-vitals-column':c.key==='cr'?'encounter-cr-column':c.key==='xp'?'encounter-xp-column':'';
    if(c.key==='vitals')return vitalCell(m,'tidy-table-cell font-data-medium '+cls,c);
    return <span key={c.key} className={'tidy-table-cell font-data-medium '+cls} data-tidy-column-key={c.key} style={width(c.widthRems)}>{value}</span>;
  };
  return <>
    <ItemsActionBar controls={controls} sectionKeys={sections.map(s=>s.key)} configSections={full.map(s=>({key:s.key,label:s.title}))} placeholder="Buscar criaturas" disableCollapse={!!controls.search.trim()} configTab="encounter-members">
      {isGm&&<TooltipButton type="button" className="button button-secondary" title="Mostrar apenas criaturas fixadas" aria-pressed={pinnedOnly} onClick={()=>setPinnedOnly(v=>!v)}><i className="fas fa-thumbtack"/> Fixados</TooltipButton>}
    </ItemsActionBar>
    {!!pinRows.length&&<div className="encounter-member-pins" aria-label="Criaturas fixadas">{pinRows.map(m=><span key={memberKey(m)} className="pill">
      <TooltipButton type="button" className="unbutton" title="Abrir ficha ou referência da criatura" onClick={()=>open(m)} onMouseEnter={()=>onEmphasized(m.id)} onMouseLeave={()=>onEmphasized(undefined)}>{m.name} {qty(m)}</TooltipButton>
      <TooltipButton type="button" className="unbutton" aria-label={'Desafixar '+m.name} onClick={()=>togglePin(m)}><i className="fas fa-times"/></TooltipButton>
    </span>)}</div>}
    {!sections.length&&<div className="empty-state-container">Nenhuma criatura corresponde aos filtros.</div>}
    {sections.map(section=><TidyItemTable key={section.key} sectionKey={section.key} title={section.title} rows={section.rows} columns={shownColumns}
      controls={controls} actionWidthRems={isGm?(canConfigure?8.25:5.25):0} minPrimaryRems={9} className="encounter-member-table" forceOpen={!!controls.search.trim()}
      empty={<div className="empty-state-container">Nenhuma criatura neste encontro.</div>}
      renderRow={(m,visible)=>{
        const actions=memberActions?.(m);
        const available=(key:string)=>visible.some(c=>c.key===key);
        const hiddenColumns=controls.layout.columns.member?.hidden??[];
        const showCompactQty=!available('quantity')&&!hiddenColumns.includes('quantity');
        const showCompactCr=!available('cr')&&!hiddenColumns.includes('cr')&&m.crKnown!==false;
        const canOpen=!!actions?.open||(!m.planned&&!!onOpenMember);
        const buttons:Record<string,ReactNode>={
          section:canConfigure?<SectionAssignmentAction controls={controls} id={'member:'+memberKey(m)} name={m.name}/>:null,
          pin:<TooltipButton type="button" className="tidy-table-button button button-borderless button-icon-only" aria-label={(pins.isPinned(memberKey(m))?'Desafixar ':'Fixar ')+m.name} aria-pressed={pins.isPinned(memberKey(m))} title={pins.isPinned(memberKey(m))?'Desafixar criatura da lista pessoal':'Fixar criatura na lista pessoal'} onClick={()=>togglePin(m)}><i className="fas fa-thumbtack"/></TooltipButton>,
          rollHp:actions?.rollHp&&<TooltipButton type="button" className="tidy-table-button button button-borderless button-icon-only" title="Rolar PV máximos" aria-label={'Rolar PV de '+m.name} onClick={actions.rollHp}><i className="fas fa-dice-d6"/></TooltipButton>,
          remove:canConfigure&&actions?.remove&&<TooltipButton type="button" className="tidy-table-button button button-borderless button-icon-only" title="Retirar do encontro, sem excluir o token do mapa" aria-label={'Retirar '+m.name+' do encontro'} onClick={actions.remove}><i className="fas fa-trash"/></TooltipButton>,
          menu:menusEnabled&&actions&&Object.values(actions).some(Boolean)&&<TidyMenuButton tooltip className="tidy-table-button button button-borderless button-icon-only" aria-label={'Mais ações de '+m.name} onClick={e=>onMenu(m,e)}><i className="fas fa-ellipsis-v"/></TidyMenuButton>,
        };
        return <div key={m.id} className="tidy-table-row secondary-member-row" data-member-id={m.id} data-context-menu="encounter-member" tabIndex={menusEnabled?0:undefined}
          onMouseEnter={()=>onEmphasized(m.id)} onMouseLeave={()=>onEmphasized(undefined)} onFocus={()=>onEmphasized(m.id)} onBlur={()=>onEmphasized(undefined)}
          onContextMenu={e=>{if(!m.planned||memberActions)onMenu(m,e);}} onKeyDown={e=>{if(!m.planned||memberActions)rowMenuKeyboard(e,anchor=>onMenu(m,anchor));}}>
          <div className="tidy-table-cell primary item-label secondary-member-name-cell">
            <SecondaryActorPortrait image={m.image} name={m.name} icon="fas fa-user"/>
            <div className="item-name flexcol flex1">
              {canOpen?<TooltipButton type="button" className="unbutton cell-name font-label-medium color-text-default" title={m.planned?'Abrir referência da criatura':'Abrir ficha da criatura'} onClick={()=>open(m)}>{m.name}</TooltipButton>:<span className="cell-name font-label-medium color-text-default">{m.name}</span>}
              {m.subtitle&&<span className="cell-context color-text-gold font-label-medium">{m.subtitle}</span>}
              {(showCompactQty||showCompactCr)&&<span className="encounter-member-compact-meta">
                {showCompactQty&&<span className="secondary-quantity-column">{qty(m)}</span>}{showCompactCr&&<span>ND {formatCr(m.cr)}</span>}
              </span>}
              {!available('vitals')&&!hiddenColumns.includes('vitals')&&vitalCell(m,"encounter-vitals-column")}
            </div>
          </div>
          {visible.map(c=>cell(m,c))}
          {isGm&&<div className="tidy-table-cell encounter-row-actions" data-tidy-column-key="row-actions" style={width(canConfigure?8.25:5.25)}>{controls.actionKeys('member',['section','pin','rollHp','remove','menu']).map(key=>buttons[key]?<span key={key}>{buttons[key]}</span>:null)}</div>}
        </div>;
      }}/>)}
  </>;
}
