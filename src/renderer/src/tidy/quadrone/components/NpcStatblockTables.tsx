import { Fragment, useState, type ReactNode } from 'react';
import { SafeExtension } from './ExtensionBoundary';
import { useTabPanelActive } from './TidyPersistentTab';
import type { CreatureData, CreatureAction, CreatureTrait, MonsterSpellEntry, MonsterUseLimit, SessionToken } from '../host-api';
import { ABILITY_LABEL, damageLabel, signed } from '../labels';
import { ItemsActionBar, TidyItemRow, TidyItemTable, matchesItem, sortItems, useItemTableControls, type ItemTableControls, type ItemColumn } from './TidyItemTable';
import { NpcLegendaries, legendaryPools, hasLairResources, LEGENDARY_ACTIONS_ID } from './NpcLegendaries';

type Uses = NonNullable<SessionToken['uses']>;
type Change = 'spend' | 'restore';
type Cast = (spellId: string, actionId?: string, extraSpellIds?: readonly string[]) => void;
export interface NpcCombatActionRequest {
  actionId: string;
  pending: boolean;
  legendaryExhausted: boolean;
  execute: (action: () => Promise<string | null>) => void;
}
export interface NpcCombatActions {
  actionIds: readonly string[];
  render: (request: NpcCombatActionRequest) => ReactNode;
}
interface ResourceProps {
  uses?: Uses;
  canEdit: boolean;
  pending: boolean;
  onChange: (id: string, change: Change) => void;
}
const GROUPS = [
  ['action', 'Ações'], ['bonus_action', 'Ações Bônus'], ['reaction', 'Reações'], ['legendary', 'Ações Lendárias'],
] as const;
const PER_LABEL: Record<string, string> = {
  day: 'por dia', short_rest: 'por descanso curto/longo', long_rest: 'por descanso longo', turn: 'por turno', round: 'por rodada',
};
const LEGENDARIES_SECTION = 'npc:legendary-trackers';

export function npcUseInfo(limit: MonsterUseLimit, id: string, uses?: Uses) {
  const max = 'recharge' in limit ? 1 : uses?.lair ? limit.lairCount ?? limit.count : limit.count;
  const spent = uses ? uses.spent[id] ?? 0 : undefined;
  const available = spent === undefined ? undefined : Math.max(0, max - spent);
  const text = 'recharge' in limit
    ? 'Recarga ' + (limit.recharge === 6 ? '6' : limit.recharge + '–6') + (available === 0 ? ' · gasta' : '')
    : (available ?? '—') + '/' + max + ' ' + (PER_LABEL[limit.per] ?? limit.per);
  return { max, spent, available, text };
}

type Feature = CreatureTrait | CreatureAction;
function featureAction(feature: Feature): CreatureAction | undefined {
  return 'activation' in feature || 'kind' in feature ? feature as CreatureAction : undefined;
}
function featureSections(creature: CreatureData) {
  const actions = creature.actions ?? [];
  const known: readonly string[] = GROUPS.map(([key]) => key);
  return [
    { key: 'feature:npc:traits', title: 'Traços', rows: creature.traits ?? [] as readonly Feature[] },
    ...GROUPS.map(([activation, title]) => ({
      key: 'feature:npc:' + activation, title, rows: actions.filter(action => (action.activation ?? 'action') === activation),
    })),
    { key: 'feature:npc:other', title: 'Outras ações', rows: actions.filter(action => !known.includes(action.activation ?? 'action')) },
  ].filter(section => section.rows.length > 0);
}
const FEATURE_COLUMNS: readonly ItemColumn[] = [
  { key: 'roll', label: 'Acerto / CD', widthRems: 4, priority: 3 },
  { key: 'uses', label: 'Usos', widthRems: 6, priority: 2 },
  { key: 'damage', label: 'Dano', widthRems: 6, priority: 1 },
  { key: 'range', label: 'Alcance', widthRems: 5, priority: 1 },
];
function publishedRoll(feature: Feature): string {
  const action = featureAction(feature);
  if (!action) return '';
  return action.kind === 'save' && action.dc !== undefined
    ? 'CD ' + action.dc + (action.ability ? ' ' + ABILITY_LABEL[action.ability].short : '')
    : action.toHit !== undefined ? signed(action.toHit) : action.dc !== undefined ? 'CD ' + action.dc : '';
}
function publishedDetails(feature: Feature): string {
  const action = featureAction(feature);
  if (!action) return '';
  return [
    publishedRoll(feature),
    action.damage?.map(damage => damage.dice + ' ' + damageLabel(damage.type)).join(' + '),
    action.reach !== undefined ? 'Alcance corpo a corpo: ' + action.reach + ' ft' : '',
    action.range !== undefined ? 'Alcance: ' + action.range + ' ft' : '',
  ].filter(Boolean).join(' · ');
}

function NpcFeatureRow({ feature, sectionKey, columns, resources, sharedLegendary, combatActions, execute, activeAction, selectAction }: {
  feature: Feature; sectionKey: string; columns: readonly ItemColumn[]; resources: ResourceProps;
  sharedLegendary?: number;
  combatActions?: NpcCombatActions;
  execute: NpcCombatActionRequest['execute'];
  activeAction: string | null;
  selectAction: (id: string | null) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const action = featureAction(feature);
  const isLegendary = action?.activation === 'legendary';
  const info = feature.limit ? npcUseInfo(feature.limit, feature.id, resources.uses) : undefined;
  const details = publishedDetails(feature);
  const panelActive = useTabPanelActive();
  const canChange = panelActive && resources.canEdit && !!resources.uses;
  const canSpend = canChange && (info !== undefined || (isLegendary && sharedLegendary !== undefined)) && !resources.pending &&
    info?.available !== 0 && (!isLegendary || sharedLegendary !== 0);
  const canRestore = canChange && !!info?.spent && !resources.pending;
  const structured = action?.kind === 'attack' || action?.kind === 'save' || action?.kind === 'spellcasting';
  const hasCombat = !!action && canChange && combatActions?.actionIds.includes(feature.id) === true;
  const legendaryExhausted = !!isLegendary && sharedLegendary === 0;
  const canExecute = hasCombat && !resources.pending && info?.available !== 0 && !legendaryExhausted;
  const combatOpen = panelActive && hasCombat && activeAction === feature.id;
  const openCombat = () => { if (canExecute) selectAction(combatOpen ? null : feature.id); };
  const useLabel = structured ? 'Registrar gasto (sem executar ação)' : 'Gastar uso (sem resolver efeitos)';
  return <TidyItemRow id={sectionKey + ':' + feature.id} kind="feat" name={feature.name}
    icon={action?.kind === 'attack' ? 'weapon' : action?.kind === 'spellcasting' ? 'spell' : 'feature'}
    subtitle={[details, info?.text].filter(Boolean).join(' · ')}
    expanded={expanded} onExpand={() => setExpanded(value => !value)} onUse={canExecute ? openCombat : undefined}
    summary={<>{feature.description || 'Descrição não publicada.'}{structured && !hasCombat && <p>Para resolver a ação com alvos, use os controles de combate do Host.</p>}</>}
    columns={columns} cell={key => key === 'roll' ? publishedRoll(feature) || '—' : key === 'damage' ? action?.damage?.map(d => d.dice + ' ' + damageLabel(d.type)).join(' + ') || '—' : key === 'range' ? [action?.reach !== undefined ? action.reach + ' ft (corpo a corpo)' : '', action?.range !== undefined ? action.range + ' ft' : ''].filter(Boolean).join(' / ') || '—' : info?.text ?? '—'}
    actionWidthRems={canChange ? 6 : 0}
    actions={canChange && <>
      {hasCombat && <button type="button" className="button button-borderless button-icon-only"
        aria-expanded={combatOpen} disabled={!canExecute && !combatOpen} title="Executar ação pelo Host" aria-label={'Executar ' + feature.name}
        onClick={() => { if (combatOpen) selectAction(null); else openCombat(); }}><i className="fas fa-dice-d20" aria-hidden="true" /></button>}
      {(info || isLegendary) && <button type="button" className="button button-borderless button-icon-only"
        disabled={!canSpend} title={useLabel} aria-label={useLabel + ': ' + feature.name}
        onClick={() => { if (canSpend) resources.onChange(feature.id, 'spend'); }}><i className="fas fa-circle-minus" aria-hidden="true" /></button>}
      {info && <button type="button" className="button button-borderless button-icon-only"
        disabled={!canRestore} title="Recuperar um uso" aria-label={'Recuperar um uso: ' + feature.name}
        onClick={() => { if (canRestore) resources.onChange(feature.id, 'restore'); }}><i className="fas fa-circle-plus" aria-hidden="true" /></button>}
    </>}
    afterRow={combatOpen && combatActions && <div className="tidy5e-embedded-panel" data-action-id={feature.id}>
      <div className="flexrow"><strong className="flex1">{feature.name}</strong>
        <button type="button" className="button button-borderless button-icon-only" aria-label="Fechar ação" onClick={() => selectAction(null)}><i className="fas fa-times" aria-hidden="true" /></button>
      </div>
      <SafeExtension id={'npc-combat:' + feature.id} context={null}
        render={() => combatActions.render({ actionId: feature.id, pending: resources.pending, legendaryExhausted, execute })} />
    </div>} />;
}

type SpellRow = { key: string; name: string; entries: readonly MonsterSpellEntry[]; level: number; multi: boolean };
export function npcSpellRows(spells: readonly MonsterSpellEntry[]): SpellRow[] {
  const groups = new Map<string, SpellRow>();
  for (const spell of spells) {
    const multi = spell.action?.count !== undefined && !!spell.action.id;
    const key = multi ? 'multi:' + spell.action!.id : JSON.stringify([spell.action?.id ?? '', spell.spellId, spell.use?.id ?? '']);
    const old = groups.get(key);
    if (old) groups.set(key, { ...old, entries: [...old.entries, spell] });
    else groups.set(key, { key, name: multi ? spell.action!.name : spell.name, entries: [spell], level: spell.level, multi });
  }
  return [...groups.values()];
}
function spellSections(spells: readonly MonsterSpellEntry[]) {
  const groups = new Map<string, { key: string; title: string; rows: SpellRow[] }>();
  for (const row of npcSpellRows(spells)) {
    const key = row.multi ? 'spell:npc:multi' : 'spell:npc:' + row.level;
    const title = row.multi ? 'Conjuração múltipla' : row.level === 0 ? 'Truques' : row.level + 'º círculo';
    const old = groups.get(key);
    if (old) old.rows.push(row);
    else groups.set(key, { key, title, rows: [row] });
  }
  return [...groups.values()].sort((a, b) => (a.rows[0]?.multi ? 99 : a.rows[0]?.level ?? 0) - (b.rows[0]?.multi ? 99 : b.rows[0]?.level ?? 0));
}
function spellUse(entry: MonsterSpellEntry) {
  return entry.action ? (entry.action.limit ? { id: entry.action.id, limit: entry.action.limit } : undefined)
    : entry.use ? { id: entry.use.id, limit: { per: 'day', count: entry.use.perDay } as MonsterUseLimit } : undefined;
}
function NpcSpellRow({ row, resources, onCast }: { row: SpellRow; resources: ResourceProps; onCast: Cast }) {
  const entry = row.entries[0]!;
  const main = row.entries.find(spell => !spell.replaces);
  const count = row.multi ? entry.action?.count ?? 0 : 1;
  const [expanded, setExpanded] = useState(false);
  const [picked, setPicked] = useState<string[]>(() => Array.from({ length: Math.max(0, Math.min(3, count)) }, () => main?.spellId ?? ''));
  const choices = picked.map(id => row.entries.find(spell => spell.spellId === id));
  const valid = !row.multi || (count >= 1 && count <= 3 && choices.length === count &&
    choices.every(Boolean) && choices.filter(spell => spell?.replaces).length <= 1);
  const limited = spellUse(entry);
  const info = limited ? npcUseInfo(limited.limit, limited.id, resources.uses) : undefined;
  const panelActive = useTabPanelActive();
  const allowed = panelActive && resources.canEdit && !!resources.uses && !resources.pending && info?.available !== 0;
  const cast = () => {
    if (!allowed || !valid) return;
    if (row.multi) {
      const [spellId, ...extra] = picked;
      if (spellId) onCast(spellId, entry.action?.id, extra);
    } else onCast(entry.spellId, entry.action?.id);
  };
  const subtitle = [row.multi ? count + ' magias por ação' : entry.action?.name, !row.multi && entry.concentration ? 'Concentração' : '', info?.text, entry.note].filter(Boolean).join(' · ');
  return <TidyItemRow id={row.key} kind="spell" name={row.name} icon="spell" subtitle={subtitle}
    expanded={expanded} onExpand={() => setExpanded(value => !value)}
    onUse={!row.multi && allowed ? cast : undefined}
    summary={row.multi ? <div className="flexcol">
      {picked.map((id, index) => <label key={index} className="flexrow">{index + 1}ª magia
        <select value={id} disabled={!allowed} onChange={event => setPicked(previous => previous.map((value, i) => i === index ? event.target.value : value))}>
          {row.entries.map(spell => <option key={spell.spellId} value={spell.spellId}>{spell.name}{spell.replaces ? ' (troca)' : ''}</option>)}
        </select>
      </label>)}
      <p className="font-default-small">Apenas uma das magias pode ser substituída.</p>
      <button type="button" className="button button-primary" disabled={!allowed || !valid} onClick={cast}>Conjurar</button>
    </div> : <>{entry.note || (entry.structured ? 'Resolução pelo Host; escolha os alvos no fluxo de combate.' : 'Resolução manual pelo mestre.')}</>}
    actionWidthRems={resources.canEdit && resources.uses ? 2 : 0}
    actions={resources.canEdit && resources.uses && <button type="button" className="button button-borderless button-icon-only"
      aria-label={'Conjurar ' + row.name} disabled={!allowed} onClick={() => row.multi ? setExpanded(true) : cast()}><i className="fas fa-wand-sparkles" aria-hidden="true" /></button>} />;
}

function SpellTable({ section, controls, resources, onCast }: {
  section: ReturnType<typeof spellSections>[number]; controls: ItemTableControls; resources: ResourceProps; onCast: Cast;
}) {
  return <TidyItemTable sectionKey={section.key} title={section.title} rows={section.rows}
    controls={controls} actionWidthRems={resources.canEdit && resources.uses ? 2 : 0}
    renderRow={row => <NpcSpellRow key={row.key} row={row} resources={resources} onCast={onCast} />} />;
}
function filteredSpells(spells: readonly MonsterSpellEntry[], controls: ItemTableControls) {
  return spellSections(spells).map(section => ({ ...section, rows: sortItems(
    section.rows.filter(row => matchesItem(controls.search, row.name, ...row.entries.flatMap(entry => [entry.name, entry.note ?? '']))),
    controls.sort, row => row.name,
  ) })).filter(section => section.rows.length > 0);
}

/** NpcStatblockTab.svelte + StatblockTables.svelte. Catalog rows are not
 * embedded documents: no add/delete/drag actions or fictional item activities. */
export function NpcStatblockContents({ creature, spells, sheetId, resources, onCast, canSetLair, onLair, combatActions, execute }: {
  creature: CreatureData; spells: readonly MonsterSpellEntry[]; sheetId: string; resources: ResourceProps; onCast: Cast;
  canSetLair: boolean; onLair: (inside: boolean) => void;
  combatActions?: NpcCombatActions; execute: NpcCombatActionRequest['execute'];
}) {
  const controls = useItemTableControls(sheetId, 'statblock');
  const panelActive = useTabPanelActive();
  const [activeAction, selectAction] = useState<string | null>(null);
  if (!panelActive && activeAction !== null) selectAction(null);
  const allFeatures = featureSections(creature);
  const allSpells = spellSections(spells);
  const showLegendary = legendaryPools(creature).length > 0 || hasLairResources(creature);
  const sharedLegendary = legendaryPools(creature, resources.uses).find(pool => pool.id === LEGENDARY_ACTIONS_ID)?.remaining;
  const features = allFeatures.map(section => ({ ...section, rows: sortItems<Feature>(
    section.rows.filter(row => matchesItem(controls.search, row.name, row.description ?? '', publishedDetails(row))),
    controls.sort, row => row.name,
  ) })).filter(section => section.rows.length > 0);
  const spellGroups = filteredSpells(spells, controls);
  const entries = [
    ...features.map(section => ({ key: section.key, render: () => <TidyItemTable
      sectionKey={section.key} title={section.title} rows={section.rows} controls={controls} columns={FEATURE_COLUMNS}
      actionWidthRems={resources.canEdit && resources.uses ? 6 : 0}
      renderRow={(feature, columns) => <NpcFeatureRow key={feature.id} feature={feature} sectionKey={section.key}
        columns={columns} resources={resources} sharedLegendary={sharedLegendary}
        combatActions={combatActions} execute={execute} activeAction={activeAction} selectAction={selectAction} />} /> })),
    ...spellGroups.map(section => ({ key: section.key, render: () => <SpellTable section={section} controls={controls} resources={resources} onCast={onCast} /> })),
  ];
  const visible = controls.orderSections(entries);
  if (activeAction !== null && (!combatActions?.actionIds.includes(activeAction) || !resources.canEdit || !features.some(section =>
    !controls.collapsed.has(section.key) && !controls.layout.sections.hidden.includes(section.key) && section.rows.some(row => row.id === activeAction)))) selectAction(null);
  return <>
    <ItemsActionBar controls={controls} sectionKeys={entries.map(section => section.key)}
      configSections={[...(showLegendary ? [{ key: LEGENDARIES_SECTION, label: 'Recursos lendários' }] : []),
        ...[...allFeatures, ...allSpells].map(section => ({ key: section.key, label: section.title }))]}
      placeholder="Buscar traços, ações e magias…" />
    <div className="tab-content">
      {showLegendary && !controls.layout.sections.hidden.includes(LEGENDARIES_SECTION) && <div className="legendaries cards-container flexrow">
        <NpcLegendaries {...resources} creature={creature} canSetLair={canSetLair} onLair={onLair} showFiligree />
      </div>}
      <div className="tidy-table-container">
        {visible.length === 0 && <div className="empty-state-container empty-state-description">
          {controls.search ? 'Nenhum resultado encontrado.' : 'Nenhum traço, ação ou magia visível.'}
        </div>}
        {visible.map(section => <Fragment key={section.key}>{section.render()}</Fragment>)}
      </div>
    </div>
  </>;
}

export function NpcSpellbookContents({ spells, sheetId, resources, onCast }: {
  spells: readonly MonsterSpellEntry[]; sheetId: string; resources: ResourceProps; onCast: Cast;
}) {
  const controls = useItemTableControls(sheetId, 'spellbook');
  const groups = controls.orderSections(filteredSpells(spells, controls));
  return <>
    <ItemsActionBar controls={controls} sectionKeys={groups.map(section => section.key)} placeholder="Buscar magias…" />
    <div className="tab-content"><div className="tidy-table-container">
      {groups.length === 0 && <div className="empty-state-container empty-state-description">Nenhuma magia visível.</div>}
      {groups.map(section => <SpellTable key={section.key} section={section} controls={controls} resources={resources} onCast={onCast} />)}
    </div></div>
  </>;
}
