import { ReorderList, ReorderRow } from '../features/list-reorder';
import { TooltipButton } from '../tooltips/TooltipButton';
import { effectiveTabPins, reorderTabPins, tabPinScope, pinCounter, type TabPinPreference, type PinResource } from '../features/tab-pin-preferences';
import { useFavoriteReorder } from '../features/use-favorite-reorder';
import { rowMenuKeyboard } from '../context-menu/secondary-row-menu';
import { featureItemReference, pinnedSpellReference } from '../features/character-item-reference';
import { inventoryActivityRoute } from '../features/inventory-activity';
import { favoriteCharges } from '../features/favorite-item-context';
import { useTabPanelActive } from './TidyPersistentTab';
import { useRef, useState, type ReactNode } from 'react';
import { GameIcon } from './GameIcon';
import { matchesItem } from './TidyItemTable';
import { signed } from '../labels';
import { spellbookSections } from '../spellbook';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../context-menu/TidyMenuButton';
import { useTidySetting, useTidySettingsStore } from '../settings/store';
import { buildFavoriteContextMenu } from '../context-menu/builders';
import type { TidyCharacterContext } from '../types';

export type PinTab = 'actions' | 'inventory' | 'features' | 'spellbook';
export interface LiveSheetPin {
  id: string;
  kind: 'attack' | 'item' | 'feature' | 'spell';
  name: string;
  icon: string;
  subtitle?: string;
  image?: string;
  value?: number | string;
  quantity?: number;
  uses?: string;
}
export function sheetPinCandidates(ctx: Pick<TidyCharacterContext, 'sheet' | 'sheetView'>,tab:PinTab):LiveSheetPin[]{
  const {sheet,sheetView}=ctx;
  const candidates: LiveSheetPin[] = [];
  if (tab === 'actions') for (const attack of sheet.attacks) {
    const image = sheetView.inventoryDetails?.[attack.instanceId]?.image ?? undefined;
    candidates.push({ id: 'attack:' + attack.instanceId, kind: 'attack', name: attack.name, icon: 'weapon', ...(image ? { image } : {}), value: signed(attack.attack.total) });
  }
  if (tab === 'actions' || tab === 'inventory') for (const line of sheet.inventory) {
    const charges = favoriteCharges(line.charges);
    const image = sheetView.inventoryDetails?.[line.instanceId]?.image ?? undefined;
    candidates.push({ id: 'item:' + line.instanceId, kind: 'item', name: line.name, icon: line.kind ?? 'other', ...(image ? { image } : {}), value: charges ? charges.available + '/' + charges.max : line.quantity, quantity:line.quantity, ...(charges?{uses:charges.available+'/'+charges.max}:{}) });
  }
  if (tab === 'actions' || tab === 'features') for (const entry of sheet.features) {
    candidates.push({ id: 'feature:' + entry.source.id + ':' + entry.feature.id, kind: 'feature', name: entry.feature.name, icon: 'feature', subtitle: entry.source.name });
  }
  if (tab === 'actions' || tab === 'spellbook') {
    for (const section of spellbookSections(sheet.spellcasting, sheetView.names, '', 'all', 'name', sheetView.spellDetails)) {
      for (const spell of section.rows) {
        candidates.push({ id: 'spell:' + spell.id, kind: 'spell', name: spell.name, icon: 'spell', subtitle: section.title, image: sheetView.spellDetails?.[spell.id]?.image ?? undefined });
      }
    }
  }
  const byId = new Map<string, LiveSheetPin>();
  const ambiguous=new Set<string>();
  for(const candidate of candidates){
    if(byId.has(candidate.id)&&candidate.kind!=='spell')ambiguous.add(candidate.id);
    else if(!byId.has(candidate.id))byId.set(candidate.id,candidate);
  }
  return [...byId.values()].filter(candidate=>!ambiguous.has(candidate.id));
}
export function liveSheetPins(ctx: Pick<TidyCharacterContext,'sheet'|'sheetView'|'favorites'>,tab:PinTab,search:string,preferences?:readonly TabPinPreference[]):LiveSheetPin[]{
  const byId=new Map(sheetPinCandidates(ctx,tab).map(pin=>[pin.id,pin]));
  return effectiveTabPins(preferences,ctx.favorites).flatMap(pref=>{
    const pin=byId.get(pref.id);
    if(!pin)return [];
    const name=pref.alias?.trim()||pin.name;
    if(!matchesItem(search,name,pin.name,pin.subtitle??''))return [];
    const value=pinCounter(pref,{defaultValue:pin.value,quantity:pin.quantity,uses:pin.uses});
    const {value:_value,...rest}=pin;
    return [{...rest,name,...(value!==undefined?{value}:{})}];
  });
}

/** SheetPinItem.svelte / SheetPinActivity.svelte (f4e01c7): native pin
 * hierarchy, using the existing scoped favorite IDs as the host adapter.
 * No fabricated aliases, activities, or resource counters. */
export function SheetPins({ ctx, tab, search, onCast, renderControls }: {
  ctx: TidyCharacterContext; tab: PinTab; search: string; onCast?: (spellId: string) => void;
  renderControls?: (pinControl: ReactNode) => ReactNode;
}) {
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [useId, setUseId] = useState<string | null>(null);
  const { openMenu } = useTidyContextMenu();
  const store=useTidySettingsStore();
  const [allPreferences]=useTidySetting('tabPinPreferences');
  const preferenceKey=tabPinScope(ctx.view.state.campaign.id,ctx.view.info.playerId,ctx.character.id,tab);
  const readSaved=()=>{const all=store.get('tabPinPreferences');return Object.hasOwn(all,preferenceKey)?all[preferenceKey]:undefined;};
  const saved=Object.hasOwn(allPreferences,preferenceKey)?allPreferences[preferenceKey]:undefined;
  const candidates=sheetPinCandidates(ctx,tab);
  const preferences=effectiveTabPins(saved,ctx.favorites);
  const pins=liveSheetPins(ctx,tab,search,saved);
  const [configOpen,setConfigOpen]=useState(false);
  const preferenceHost=useRef({ctx,preferenceKey,candidates});
  preferenceHost.current={ctx,preferenceKey,candidates};
  const updatePins=(change:(current:TabPinPreference[])=>TabPinPreference[])=>{
    const now=preferenceHost.current;
    if(now.preferenceKey!==preferenceKey)return;
    const all=store.get('tabPinPreferences');
    const current=effectiveTabPins(readSaved(),now.ctx.favorites);
    const next=change(current);
    if(JSON.stringify(next)!==JSON.stringify(current))store.set('tabPinPreferences',{...all,[preferenceKey]:next});
  };
  const resetPins=()=>{
    if(preferenceHost.current.preferenceKey!==preferenceKey)return;
    const all={...store.get('tabPinPreferences')};delete all[preferenceKey];store.set('tabPinPreferences',all);
  };
  const { sheet, slots, canEdit, actions } = ctx;
  const panelActive = useTabPanelActive();
  const [menusEnabled]=useTidySetting('useContextMenu');
  const pinContext:TidyCharacterContext={...ctx,favorites:new Set(preferences.map(row=>row.id)),moveFavorite:(id,target,position)=>{
    if(!panelActive)return;
    updatePins(current=>reorderTabPins(current,id,target,position));
  }};
  const reorder=useFavoriteReorder(pinContext,pins.map(pin=>pin.id),panelActive,tab);
  const canConfigure = panelActive && ctx.canEdit && ctx.unlocked;
  if(configOpen&&!canConfigure)setConfigOpen(false);
  const live = (id: string) => panelActive && pins.some(pin => pin.id === 'item:' + id);
  if (inspectId !== null && !live(inspectId)) setInspectId(null);
  if (useId !== null && (!canEdit || !live(useId))) setUseId(null);
  const inspectLine = inspectId !== null && live(inspectId) ? sheet.inventory.find(line => line.instanceId === inspectId) : undefined;
  const useLine = useId !== null && live(useId) ? sheet.inventory.find(line => line.instanceId === useId) : undefined;
  function command(pin: LiveSheetPin): { use?: () => void; inspect?: () => void;  } {
    const id = pin.id.slice(pin.kind.length + 1);
    if (pin.kind === 'attack') {
      const attack = sheet.attacks.find(entry => entry.instanceId === id);
      if (attack) return { use: canEdit && ctx.roller ? () => ctx.roller?.attack(attack) : undefined,
        inspect: () => ctx.setDetail({ title: attack.name, stat: attack.attack, signedTotal: true }) };
    }
    if (pin.kind === 'item') {
      const line = sheet.inventory.find(entry => entry.instanceId === id);
      if (line) {
        const inspect = slots.inventoryItemSheet ? () => setInspectId(id) : undefined;
        const route = inventoryActivityRoute(line, { canEdit: canEdit && panelActive, useForm: !!slots.itemUseForm, chargesForm: !!slots.itemChargesControl, itemSheet: !!slots.inventoryItemSheet });
        return { inspect, use: route === 'scroll' ? () => { void actions.readItem(id); } : route === 'sheet' ? inspect :
          route === 'inline' ? () => setUseId(previous => previous === id ? null : id) : undefined };
      }
    }
    if (pin.kind === 'feature') {
      const entry = sheet.features.find(feature => 'feature:' + feature.source.id + ':' + feature.feature.id === pin.id);
      if (entry) return { inspect: () => ctx.openItemReference?.(featureItemReference(ctx, entry)) };
    }
    if (pin.kind === 'spell') {
      const castable = sheet.spellcasting.castable?.some(spell => spell.spellId === id);
      return { use: canEdit && castable && sheet.spellcasting.canCast !== false && slots.castSpellForm && onCast ? () => onCast(id) : undefined,
        inspect: () => ctx.openItemReference?.(pinnedSpellReference(ctx, id, pin.name)) };
    }
    return {};
  }
  const latest=useRef({ctx,panelActive,menusEnabled,pins,command});
  latest.current={ctx,panelActive,menusEnabled,pins,command};
  return <>
    {renderControls ? renderControls(canConfigure && <TooltipButton type="button" className="button button-secondary button-small button-icon-only"
      aria-label="Configurar fixados" title="Configurar fixados" aria-expanded={configOpen} onClick={() => setConfigOpen(value => !value)}>
      <i className="fas fa-thumbtack" aria-hidden="true" />
    </TooltipButton>) : canConfigure && <div className="flexrow controls-row"><button type="button" className="button button-borderless button-small"
      aria-expanded={configOpen} onClick={() => setConfigOpen(value => !value)}><i className="fas fa-thumbtack" aria-hidden="true" /> Configurar fixados</button></div>}
    {canConfigure&&configOpen&&<fieldset key={preferenceKey} className="flexcol"><legend>Fixados nesta aba</legend>
      <p className="hint">{saved===undefined?'Herdados dos favoritos até a primeira alteração.':'Configuração independente dos favoritos.'}</p>
      {candidates.map(candidate=>{
        const pref=preferences.find(row=>row.id===candidate.id);
        const change=(patch:Partial<TabPinPreference>)=>updatePins(current=>current.map(row=>row.id===candidate.id?{...row,...patch}:row));
        return <div key={candidate.id} className="flexcol">
          <label className="checkbox"><input type="checkbox" checked={!!pref} onChange={event=>{
            if(!panelActive||!preferenceHost.current.candidates.some(row=>row.id===candidate.id))return;
            updatePins(current=>event.target.checked?(current.some(row=>row.id===candidate.id)?current:[...current,{id:candidate.id}]):current.filter(row=>row.id!==candidate.id));
          }}/> {candidate.name}</label>
          {pref&&<div className="flexrow">
            <input aria-label={'Apelido de '+candidate.name} placeholder="Apelido (opcional)" maxLength={128} value={pref.alias??''} onChange={event=>change({alias:event.target.value})}/>
            <select aria-label={'Contador de '+candidate.name} value={pref.resource??'default'} onChange={event=>{
              const value=event.target.value as PinResource;
              if(value==='default'||value==='none'||(value==='quantity'&&candidate.quantity!==undefined)||(value==='limited-uses'&&candidate.uses!==undefined))change({resource:value});
            }}><option value="default">Padrão</option><option value="none">Sem contador</option>{(candidate.quantity!==undefined||pref.resource==='quantity')&&<option value="quantity" disabled={candidate.quantity===undefined}>Quantidade</option>}{(candidate.uses!==undefined||pref.resource==='limited-uses')&&<option value="limited-uses" disabled={candidate.uses===undefined}>Usos limitados</option>}</select>
          </div>}
        </div>;
      })}
      <button type="button" className="button button-secondary" disabled={saved===undefined} onClick={resetPins}>Voltar a herdar favoritos</button>
    </fieldset>}
    {pins.length > 0 && <ReorderList {...reorder.list}><div className="sheet-pins" data-tidy-sheet-part="sheet-pins">
      {pins.map(pin => {
        const { use, inspect } = command(pin);
        const resolve=()=>{
          const now=latest.current;
          const current=now.pins.find(row=>row.id===pin.id);
          return now.panelActive && current && now.ctx.character.id===ctx.character.id && now.pins.some(row=>row.id===pin.id) && preferenceHost.current.preferenceKey===preferenceKey ? {now,current}:undefined;
        };
        const unpin = () => {if(resolve())updatePins(current=>current.filter(row=>row.id!==pin.id));};
        const primary = use ?? inspect;
        const menu = (event: Parameters<typeof openMenu>[0]) => {
          if(!menusEnabled||!resolve())return;
          const run=(kind:'use'|'inspect')=>{const live=resolve();if(live?.now.menusEnabled)live.now.command(live.current)[kind]?.();};
          openMenu(event,[...buildFavoriteContextMenu({onUse:use?()=>run('use'):undefined,onInspect:inspect?()=>run('inspect'):undefined,onRemoveFavorite:()=>{if(latest.current.menusEnabled)unpin();},pin:true}),...reorder.menu(pin.id)],ctx.theme);
        };
        return <ReorderRow key={pin.id} className={`sheet-pin${pin.kind === 'attack' ? ' attribute-pin' : ''}`} data-pin-id={pin.id} {...reorder.handlers(pin.id,pin.name)} onContextMenu={menu} onKeyDown={event=>{
          if(menusEnabled&&(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))){rowMenuKeyboard(event,menu);return;}
          reorder.keyboard(event,pin.id);
        }}>
          <div className="pin-document-image">
            <TooltipButton type="button" className="tidy-table-row-use-button" disabled={!primary} aria-label={use ? 'Usar ' + pin.name : 'Ver ' + pin.name} onClick={primary}>
              {pin.image ? <img className="item-image" src={pin.image} alt="" /> : <GameIcon name={pin.icon} className="item-image" />}
              <span className="roll-prompt"><i className={use ? 'fas fa-dice-d20' : 'fas fa-book-open'} aria-hidden="true" /></span>
            </TooltipButton>
          </div>
          <div className="pin-details">
            <div className="pin-name-container flexrow" title={pin.name}>
              <button type="button" className="button button-borderless font-label-medium pin-name truncate flex1" disabled={!inspect} onClick={inspect}>{pin.name}</button>
            </div>
            {pin.value !== undefined ? <div className="pin-counter"><span className="font-data-medium">{pin.value}</span></div> :
              pin.subtitle && <div className="pin-context"><span className="subtitle font-default-medium color-text-lighter truncate">{pin.subtitle}</span></div>}
          </div>
          {panelActive && (menusEnabled ? <TidyMenuButton tooltip className="button button-icon-only button-borderless" aria-label={'Opções de ' + pin.name} onClick={menu}><i className="fas fa-ellipsis-vertical" /></TidyMenuButton> : <TooltipButton type="button" className="button button-icon-only button-borderless" aria-label={'Desafixar ' + pin.name} onClick={unpin}><i className="fa-regular fa-thumbtack"/></TooltipButton>)}
        </ReorderRow>;
      })}
    </div></ReorderList>}
    {canEdit && panelActive && useLine && <div className="tidy5e-embedded-panel">
      <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Fechar uso de item" onClick={() => setUseId(null)}><i className="fas fa-times" /></TooltipButton>
      {(useLine.charges != null || useLine.spells != null) && slots.itemChargesControl?.({ ctx, line: useLine })}
      {useLine.use != null && slots.itemUseForm?.({ ctx, line: useLine, onDone: () => setUseId(null) })}
    </div>}
    {inspectLine && slots.inventoryItemSheet?.({ ctx, line: inspectLine, onClose: () => setInspectId(null) })}
  </>;
}
