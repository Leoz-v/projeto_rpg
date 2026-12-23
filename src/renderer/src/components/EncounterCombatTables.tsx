import { TooltipButton } from '../tidy/quadrone/tooltips/TooltipButton';
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { ItemsActionBar, TidyItemTable, matchesItem, sortItems, useItemTableControls, type ItemColumn } from '../tidy/quadrone/components/TidyItemTable';
import type { TidyEncounterMember } from '../tidy';
import { useTidyContextMenu, type ContextMenuItem, type MenuEvent } from '../tidy/quadrone/context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../tidy/quadrone/context-menu/TidyMenuButton';
import { rowMenuKeyboard } from '../tidy/quadrone/context-menu/secondary-row-menu';
import { useTidySetting } from '../tidy/quadrone/settings/store';
import { useTabPanelActive } from '../tidy/quadrone/components/TidyPersistentTab';

const specs = {
  cr: { key:'cr', label:'ND', tooltip:'Nível de desafio publicado da criatura.', widthRems:2.5, priority:100 },
  quantity: { key:'quantity', label:'Qtd', tooltip:'Quantidade de criaturas nesta linha.', widthRems:2.6, priority:110 },
  include: { key:'include', label:'Incl.', tooltip:'Incluir este membro na preparação do combate.', widthRems:3, priority:400 },
  surprised: { key:'surprised', label:'Surp.', tooltip:'Surpresa: aplica desvantagem à rolagem de iniciativa do membro.', widthRems:3, priority:300 },
  hidden: { key:'hidden', label:'Ocult.', tooltip:'Ocultar do carrossel dos jogadores, sem ocultar o token no mapa.', widthRems:3.2, priority:300 },
  initiative: { key:'initiative', label:'Iniciativa', tooltip:'Valor da iniciativa; no plano, vazio deixa a rolagem pendente.', widthRems:5, priority:600 },
  duration: { key:'duration', label:'Rod.', tooltip:'Duração do evento em rodadas; 0 indica evento permanente.', widthRems:3.4, priority:350 },
} satisfies Record<string,ItemColumn>;
export type CombatColumn = keyof typeof specs;
type CombatAction = 'roll'|'visibility'|'defeated'|'remove'|'add'|'removeEvent'|'placeholder';
export interface CombatRowAction { icon:string;label:string;run:()=>void;disabled?:boolean;pressed?:boolean;danger?:boolean }
export function combatRowAction(icon:string,label:string,run:()=>void,disabled=false,pressed?:boolean,danger=false):CombatRowAction {
  return {icon,label,run,disabled,pressed,danger};
}
type SectionKey = 'combat:roster'|'combat:events'|'combat:live'|'combat:outside';
const sectionConfig = [
  {key:'combat:roster',label:'Combatentes a preparar'},
  {key:'combat:events',label:'Eventos planejados'},
  {key:'combat:live',label:'Ordem de combate'},
  {key:'combat:outside',label:'Fora do combate'},
];
const requiredControls = new Set<CombatColumn>(['include','surprised','hidden','initiative','duration']);
const width=(n:number)=>({'--tidy-table-column-width':String(n)+'rem'} as CSSProperties);
export interface CombatTableRow {
  id:string;name:string;primary:ReactNode;cells:Partial<Record<CombatColumn,ReactNode>>;
  actions?:Partial<Record<CombatAction,CombatRowAction|false>>;
  className?:string;current?:boolean;combatantId?:string;
}
export interface CombatTableSection {
  key:SectionKey;title:string;rows:CombatTableRow[];columns:readonly CombatColumn[];className:string;empty?:ReactNode;
  actionWidth?:number;
}
export function combatMemberColumns(member:TidyEncounterMember|undefined):Partial<Record<CombatColumn,ReactNode>> {
  const cr=member?.cr;
  // Combat rows are individual tokens or planned positions, never grouped actors.
  return {cr:cr===undefined||member?.crKnown===false?'—':cr===0.125?'1/8':cr===0.25?'1/4':cr===0.5?'1/2':String(cr),quantity:'×1'};
}

/** Both combat phases share the encounter's *local* presentation layout. The
 * current initiative sequence and masks are supplied by the caller, not calculated here. */
export function EncounterCombatTables({documentId,sections,live=false,canConfigure=true,toolbar}:{
  documentId:string;sections:CombatTableSection[];live?:boolean;canConfigure?:boolean;toolbar?:ReactNode;
}) {
  const controls=useItemTableControls(documentId,'combat','encounter',canConfigure);
  const filtered=controls.orderSections(sections.map(section=>({...section,rows:(live&&section.key==='combat:live'?section.rows:sortItems(section.rows,live?'original':controls.sort,r=>r.name))
    .filter(r=>r.current||matchesItem(controls.search,r.name))})));
  const active=useTabPanelActive();
  const [menus]=useTidySetting('useContextMenu');
  const {openMenu}=useTidyContextMenu();
  const forceOpen=!!controls.search.trim();
  const latest=useRef({filtered,active,menus,collapsed:controls.collapsed,forceOpen});
  useLayoutEffect(()=>{latest.current={filtered,active,menus,collapsed:controls.collapsed,forceOpen};},[filtered,active,menus,controls.collapsed,forceOpen]);
  const menu=(section:SectionKey,row:CombatTableRow,event:MenuEvent)=>{
    if(!menus||!active)return;
    const actions=row.actions??{};
    const items:ContextMenuItem[]=controls.actionKeys('combat',Object.keys(actions)).flatMap(key=>{
      const action=actions[key as CombatAction];
      if(!action)return [];
      return [{id:key,label:action.label,icon:'fas fa-'+action.icon,danger:action.danger,disabled:action.disabled,group:action.danger?'be-careful':'action',
        onSelect:()=>{
          const now=latest.current;
          if(!now.active||!now.menus||(!now.forceOpen&&now.collapsed.has(section)))return;
          const current=now.filtered.find(s=>s.key===section)?.rows.find(r=>r.id===row.id)?.actions?.[key as CombatAction];
          if(current&&!current.disabled&&current.label===action.label&&current.pressed===action.pressed)current.run();
        }}];
    });
    if(items.length)openMenu(event,items,event.currentTarget instanceof HTMLElement&&event.currentTarget.closest('.theme-light')?'theme-light':'theme-dark');
  };
  return <>
    <ItemsActionBar controls={controls} sectionKeys={filtered.map(s=>s.key)} configSections={sectionConfig}
      placeholder="Buscar combatentes" configTab="encounter-combat" disableCollapse={!!controls.search.trim()} disableSort={live}/>
    {toolbar}
    {live&&controls.search.trim()&&<p className="hint">Filtro apenas visual; o turno atual permanece visível.</p>}
    {!filtered.length&&<p className="hint">Seções ocultas. Use Configurar aba para restaurá-las.</p>}
    {filtered.map(s=><TidyItemTable key={s.key} sectionKey={s.key} title={s.title} rows={s.rows}
      columns={s.columns.map(key=>specs[key])} controls={controls} actionWidthRems={s.actionWidth??0} minPrimaryRems={8}
      className={'encounter-configurable-combat '+s.className} forceOpen={!!controls.search.trim()}
      empty={controls.search.trim()?<p className="hint">Nenhum combatente corresponde à busca.</p>:s.empty}
      renderRow={(row,visible)=>{
        const hidden=s.columns.filter(key=>!visible.some(v=>v.key===key)&&row.cells[key]!==undefined);
        const explicitlyHidden=controls.layout.columns.combat?.hidden??[];
        const compact=hidden.filter(key=>!explicitlyHidden.includes(key));
        const tucked=hidden.filter(key=>explicitlyHidden.includes(key)&&requiredControls.has(key));
        const compactCell=(key:CombatColumn)=><div key={key} className="encounter-combat-compact-field"><span>{specs[key].label}</span>{row.cells[key]}</div>;
        const actions=row.actions??{};
        const canMenu=menus&&Object.values(actions).some(Boolean);
        return <div key={row.id} className={'tidy-table-row '+(row.className??'')} data-combatant-id={row.combatantId} aria-current={row.current?'step':undefined} tabIndex={canMenu?0:undefined}
          onContextMenu={e=>{if(canMenu&&!(e.target instanceof Element&&e.target.closest('input,textarea')))menu(s.key,row,e);}}
          onKeyDown={e=>{if(canMenu&&!(e.target instanceof Element&&e.target.closest('input,textarea')))rowMenuKeyboard(e,event=>{menu(s.key,row,event);});}}>
          <div className="tidy-table-cell primary encounter-combat-primary">
            {row.primary}
            {!!compact.length&&<div className="encounter-combat-compact">{compact.map(compactCell)}</div>}
            {!!tucked.length&&<details className="encounter-combat-extra"><summary>Controles ocultos</summary><div className="encounter-combat-compact">{tucked.map(compactCell)}</div></details>}
          </div>
          {visible.map(column=><div key={column.key} className="tidy-table-cell encounter-combat-column" data-tidy-column-key={column.key} style={width(column.widthRems)}>{row.cells[column.key as CombatColumn]??'—'}</div>)}
          {!!s.actionWidth&&<div className="tidy-table-cell encounter-combat-buttons encounter-combat-row-actions" data-tidy-column-key="row-actions" style={width(s.actionWidth)}>
            {controls.actionKeys('combat',[...Object.keys(actions),...(canMenu?['menu']:[])]).map(key=>{
              if(key==='menu')return <TidyMenuButton key={key} tooltip className="button button-borderless" aria-label={'Mais ações de '+row.name} onClick={e=>{menu(s.key,row,e);}}><i className="fas fa-ellipsis-v"/></TidyMenuButton>;
              const action=actions[key as CombatAction];
              return action?<TooltipButton key={key} type="button" className="button button-borderless" title={action.label} aria-label={action.label} aria-pressed={action.pressed} disabled={action.disabled} onClick={action.run}><i className={'fas fa-'+action.icon} aria-hidden/></TooltipButton>:null;
            })}
          </div>}
        </div>;
      }}/>)}
  </>;
}
