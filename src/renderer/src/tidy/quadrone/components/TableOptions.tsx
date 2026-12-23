import { useState } from 'react';
import { DocumentSheetDialog } from '../applications/Dialogs';
import { SortableConfigurationList } from './SortableConfigurationList';
import { GoldHeaderUnderline } from './GoldHeaderUnderline';
import { ATTACK_ROW_ACTIONS, FEATURE_ROW_ACTIONS, INVENTORY_ROW_ACTIONS, SPELL_ROW_ACTIONS } from '../features/row-actions';
import { ACTION_LABELS, COLUMN_OPTIONS, DOMAIN_LABELS, emptyList, emptyTableLayout, orderedEntries, mergeLayoutOrder, type LayoutEntry, type LayoutList, type TableDomain, type TableLayout } from '../features/table-layout';

const ACTION_OPTIONS: Record<TableDomain, LayoutEntry[]> = {
  attack: ATTACK_ROW_ACTIONS.map(({key}) => ({key,label:ACTION_LABELS[key] ?? key})),
  inventory: INVENTORY_ROW_ACTIONS.map(({key}) => ({key,label:ACTION_LABELS[key] ?? key})),
  feature: FEATURE_ROW_ACTIONS.map(({key}) => ({key,label:key === 'menu' ? 'Menu da característica' : ACTION_LABELS[key] ?? key})),
  spell: SPELL_ROW_ACTIONS.map(({key}) => ({key,label:ACTION_LABELS[key] ?? key})),
  container: [],
  combat: [{key:'roll',label:'Rolar iniciativa'},{key:'visibility',label:'Visibilidade no carrossel'},{key:'defeated',label:'Marcar como derrotado'},{key:'remove',label:'Retirar do combate'},{key:'add',label:'Incluir no combate'},{key:'removeEvent',label:'Remover evento'},{key:'placeholder',label:'Criar marcador de criatura'},{key:'menu',label:'Menu de combate'}],
  member: [{key:'section',label:'Escolher seção'},{key:'pin',label:'Fixar'},{key:'rollHp',label:'Rolar PV'},{key:'remove',label:'Retirar do encontro'},{key:'menu',label:'Menu da criatura'}],
};
const TAB_DOMAINS: Record<string, TableDomain[]> = {
  actions:['attack','inventory','spell','feature'], inventory:['inventory','container'], 'npc-inventory':['inventory'], 'group-inventory':['container'], 'encounter-inventory':['inventory'], 'encounter-members':['member'], 'encounter-combat':['combat'], features:['feature'], spellbook:['spell'], 'npc-spellbook':['spell'], statblock:['feature','spell'],
};
/** Native SortableListbox hierarchy, with keyboard/button and drag reordering.
 * Visibility is a local presentation preference, never document permissions. */
function SortableList({ entries, value, onChange, visibility }: { entries: readonly LayoutEntry[]; value: LayoutList; onChange: (value: LayoutList) => void; visibility: boolean }) {
  const rows = orderedEntries(entries, value, true).map(row => ({id:row.key,title:row.label,show:!value.hidden.includes(row.key)}));
  return <SortableConfigurationList rows={rows} label="Ordem" onReorder={ids => onChange({...value,order:mergeLayoutOrder(ids,value.order)})}
    onToggle={visibility ? id => onChange({...value,hidden:value.hidden.includes(id) ? value.hidden.filter(key => key !== id) : [...value.hidden,id]}) : undefined} />;
}

/** SheetTabOptions.svelte section options + standalone column/action partitions.
 * The latter are local adapters to the upstream column and row action runtimes. */
export function TableOptions({ tab, sections, layout, onSave, onClose }: {tab:string; sections:readonly LayoutEntry[]; layout:TableLayout; onSave:(value:TableLayout)=>void; onClose:()=>void}) {
  const [draft,setDraft] = useState(layout);
  const columnOptions = (domain: TableDomain) => tab === 'encounter-inventory' && domain === 'inventory' ? [...COLUMN_OPTIONS.inventory,{key:'price',label:'Preço'}] : tab === 'npc-inventory' && domain === 'inventory' ? [{key:'quantity',label:'Quantidade'}, {key:'uses',label:'Usos'}, {key:'contents',label:'Itens'}] : (tab === 'npc-spellbook' || tab === 'statblock') && domain === 'spell' ? [{key:'uses',label:'Usos'}, ...COLUMN_OPTIONS.spell] : tab === 'group-inventory' && domain === 'container' ? [...COLUMN_OPTIONS.container, {key:'uses',label:'Usos'}, {key:'time',label:'Tempo'}, {key:'price',label:'Preço'}, {key:'capacityTracker',label:'Capacidade'}, {key:'capacityBar',label:'Barra de capacidade'}] : tab === 'statblock' && domain === 'feature' ? COLUMN_OPTIONS.feature.filter(row => ['roll', 'uses', 'damage', 'range', 'activation', 'recovery'].includes(row.key)) : COLUMN_OPTIONS[domain];
  const actionOptions = (domain: TableDomain) => tab === 'encounter-inventory' && domain === 'inventory' ? ['section','pin','inspect','transfer','remove','menu'].map(key=>({key,label:({pin:'Fixar',transfer:'Transferir',menu:'Menu do item'} as Record<string,string>)[key]??ACTION_LABELS[key]??key})) : tab === 'npc-inventory' && domain === 'inventory' ? ['section', 'favorite', 'pin', 'inspect', 'equip', 'attune', 'remove', 'menu'].map(key => ({key, label: key === 'pin' ? 'Fixar' : key === 'menu' ? 'Menu do item' : ACTION_LABELS[key] ?? key})) : (tab === 'npc-spellbook' || tab === 'statblock') && domain === 'spell'
    ? ['section', 'favorite', 'pin', 'menu'].map(key => ({ key, label: key === 'pin' ? 'Fixar' : ACTION_LABELS[key] ?? key }))
    : tab === 'statblock' && domain === 'feature'
      ? ['section', 'favorite', 'pin', 'inspect', 'use', 'spend', 'restore', 'menu'].map(key => ({ key, label: ({ pin: 'Fixar', spend: 'Registrar gasto', restore: 'Recuperar uso', menu: 'Menu da característica' } as Record<string, string>)[key] ?? ACTION_LABELS[key] ?? key }))
      : ACTION_OPTIONS[domain];
  return <DocumentSheetDialog title="Configurar aba" iconClass="fas fa-gear" dialogClass="sheet-tab-configuration"
    confirmLabel="Salvar" cancelLabel="Cancelar" onClose={onClose} onConfirm={() => {onSave(draft);onClose();}}>
    <fieldset className="section-config-container">
      <legend>Seções<GoldHeaderUnderline /></legend>
      <SortableList entries={sections} value={draft.sections} visibility onChange={sections => setDraft(previous => ({...previous,sections}))} />
    </fieldset>
    {(TAB_DOMAINS[tab] ?? []).map(domain => <fieldset key={domain}>
      <legend>{DOMAIN_LABELS[domain]}<GoldHeaderUnderline /></legend>
      {columnOptions(domain).length > 0 && <><h3 className="font-title-small">Colunas</h3>
        <SortableList entries={columnOptions(domain)} value={draft.columns[domain] ?? emptyList()} visibility
          onChange={value => setDraft(previous => ({...previous,columns:{...previous.columns,[domain]:value}}))} /></>}
      {actionOptions(domain).length > 0 && <><h3 className="font-title-small">Ordem das ações</h3>
        <SortableList entries={actionOptions(domain)} value={draft.actions[domain] ?? emptyList()} visibility={false}
          onChange={value => setDraft(previous => ({...previous,actions:{...previous.actions,[domain]:value}}))} /></>}
    </fieldset>)}
    <button type="button" className="button button-secondary" onClick={() => setDraft(emptyTableLayout())}>Restaurar padrões</button>
  </DocumentSheetDialog>;
}
