import { useState } from 'react';
import { SpellReferenceDefinitionActions } from '../../../components/content/CatalogDefinitionActions';
import type { MonsterSpellEntry, SessionToken, CreatureData } from '../host-api';
import type { TidyTheme } from '../types';
import { TidyItemSheet } from '../sheets/TidyItemSheet';
import { npcSpellReference } from './npc-spell-presentation';
import { NpcCastingDialog, npcSpellAvailable, npcSpellRows, npcUseInfo, spellUse, type Cast, type ResourceProps, type SpellRow } from './NpcStatblockTables';
import { SectionAssignmentPicker } from './SectionAssignmentAction';
import type { ItemTableControls } from './TidyItemTable';
import { legendaryPools, LEGENDARY_ACTIONS_ID } from './NpcLegendaries';
import { assignedSection } from '../features/custom-item-sections';

type ItemProps = Parameters<typeof TidyItemSheet>[0];

export function NpcSpellReferenceWindow({ entry, sheetId, theme, api, rollDescription, shareDescription, onClose, controls, statblockControls, canOrganize = controls.canConfigure, uses, creature, castRow, resources, onCast }: {
  entry: MonsterSpellEntry; sheetId: string; theme: TidyTheme; api: ItemProps['api'];
  rollDescription?: ItemProps['rollDescription']; shareDescription?: ItemProps['shareDescription']; onClose: () => void; controls: ItemTableControls;
  statblockControls?: ItemTableControls; canOrganize?: boolean; uses?: SessionToken['uses']; creature?: CreatureData | undefined;
  castRow?: SpellRow | undefined; resources?: ResourceProps; onCast?: Cast;
}) {
  const item = npcSpellReference(entry, sheetId);

  const [casting,setCasting]=useState(false);
  const [chooseSection, setChooseSection] = useState<'spellbook'|'statblock'|null>(null);
  const row = npcSpellRows([entry])[0];
  const assignmentId = row ? 'spell:' + row.key : undefined;
  const current = assignmentId ? assignedSection(controls.customSections.assignments, assignmentId) : undefined;
  const section = current ?? (row?.multi ? 'Conjuração múltipla' : item.reference?.defaultSection ?? 'Padrão');
  const statblockSection = assignmentId && statblockControls ? assignedSection(statblockControls.customSections.assignments, assignmentId) : undefined;
  const limited = spellUse(entry);
  const balance = limited ? npcUseInfo(limited.limit, limited.id, uses) : undefined;
  const legendary = creature && entry.activation==='legendary' ? legendaryPools(creature,uses).find(pool=>pool.id===LEGENDARY_ACTIONS_ID) : undefined;
  const resourceRows = [
    ...(balance ? [{label: entry.action?.name ?? 'Usos da magia', available: balance.available, max: balance.max, recovery: balance.recovery, note: entry.action ? 'Reserva da ação' : undefined}] : []),
    ...(legendary ? [{label: 'Ações lendárias', available: legendary.remaining, max: legendary.max, recovery: 'Por rodada', note: 'Reserva compartilhada'}] : []),
    ...(!balance && !legendary ? [entry.activation==='legendary' ? {label: 'Ações lendárias', note: 'Reserva compartilhada indisponível'} : {label: 'À vontade', note: 'Sem limite de usos declarado no bloco'}] : []),
    ...(entry.action?.count !== undefined ? [{label: 'Conjurações por ação', note: String(entry.action.count)}] : []),
  ];
  const live = item.reference ? { ...item, spellHeader: {...item.spellHeader, resourceRows, ...(balance ? {uses: {available:balance.available,max:balance.max,recovery:balance.recovery}} : {}), ...(legendary ? {sharedUses:{available:legendary.remaining,max:legendary.max,recovery:'Ações lendárias · por rodada'}} : {})}, reference: { ...item.reference, assignmentId,
    sidebar: [...item.reference.sidebar, { title: 'Seções', rows: [{ label: 'Magias', value: section }, ...(statblockControls ? [{label:'Ações',value:statblockSection??'Padrão'}] : [])] }] } } : item;
  const canCast=!!(castRow&&resources&&onCast&&npcSpellAvailable(castRow,resources,legendary?.remaining)&&!resources.pending);
  const spellUsage=balance?String(balance.available??'—')+'/'+String(balance.max):legendary?String(legendary.remaining)+'/'+String(legendary.max):entry.activation==='legendary'?'Lendária':'À vontade';
  const activities=live.activities?.map(activity=>({...activity,spellUsesText:spellUsage}));
  return <>
    <TidyItemSheet item={{...live,activities}} onUseActivity={canCast?()=>setCasting(true):undefined} canEdit={false} api={api} themeParent={{ id: sheetId, documentName: 'Actor', type: 'npc' }}
      referenceDefinitionAction={entry.presentation?.publication ? <SpellReferenceDefinitionActions spellId={entry.spellId} sourceImage={entry.presentation.image} sourceLabel={entry.presentation.publication}/> : undefined}
      onClose={onClose} rollDescription={rollDescription} shareDescription={shareDescription} onReferenceSection={assignmentId && canOrganize ? kind=>setChooseSection(kind==='actions'?'statblock':'spellbook') : undefined} referenceEditor={assignmentId && canOrganize ? {
        onExit: () => setChooseSection(null), controls: <><button type="button" className="button button-secondary"
          onClick={() => setChooseSection('spellbook')}>Escolher seção.</button>{statblockControls && <button type="button" className="button button-secondary" onClick={()=>setChooseSection('statblock')}>Escolher seção de ações…</button>}</>,
      } : undefined} />
    {casting&&castRow&&resources?.canEdit&&onCast&&<NpcCastingDialog row={castRow} resources={resources} sharedLegendary={legendary?.remaining} theme={theme} onCast={onCast} initialSpellId={entry.spellId} onClose={()=>setCasting(false)}/>}
    {chooseSection && assignmentId && canOrganize && <SectionAssignmentPicker controls={{ ...(chooseSection==='statblock' && statblockControls ? statblockControls : controls), canConfigure: true }} id={assignmentId} name={row?.name ?? item.name}
      initialTheme={theme} onClose={() => setChooseSection(null)} />}
  </>;
}