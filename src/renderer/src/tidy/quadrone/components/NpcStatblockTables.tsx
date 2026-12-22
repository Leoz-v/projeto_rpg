import { Fragment, useState, useRef, useEffect, type ReactNode, type MouseEvent, type RefObject } from 'react';
import { SPELL_COLUMNS, SpellCellValue, schoolIcon } from '../tabs/SpellbookTab';
import { InlineSpellCasting } from './InlineSpellCasting';
import { RowActionsColumn } from './RowActionsColumn';
import { getRowActionWidthRems } from '../features/row-actions';
import { SpellbookFilters } from './SpellbookFilters';
import { NpcSpellCatalog, type LoadNpcSpellCatalog } from './NpcSpellCatalog';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { TooltipButton } from '../tooltips/TooltipButton';

import { NpcSpellArtwork } from './NpcSpellArtwork';
import { useSheetPins } from '../features/sections-and-columns';
import { TidyMenuButton } from '../context-menu/TidyMenuButton';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { ReorderList, ReorderRow, useListReorder } from '../features/list-reorder';
import { rowMenuKeyboard } from '../context-menu/secondary-row-menu';
import { buildItemContextMenu, buildFavoriteContextMenu } from '../context-menu/builders';
import { useTidySetting, useTidySettingsStore } from '../settings/store';
import { effectiveTabPins, pinCounter, reorderTabPins, tabPinScope, type TabPinPreference } from '../features/tab-pin-preferences';
import { applyCustomSections, appendGlobalSections } from '../features/custom-item-sections';
import { SectionAssignmentAction, SectionAssignmentPicker } from './SectionAssignmentAction';
import { hasSpellFilters } from '../spellbook';
import { ItemReferenceDescription } from './ItemReferenceDescription';
import { npcMatchesSpellFilters, npcSpellcastingProfiles, npcSpellRoll, npcSpellTime } from './npc-spell-presentation';
import type { SpellFilterChoices } from '../spellbook';
import type { TidyTheme } from '../types';
import { SafeExtension } from './ExtensionBoundary';
import { useTabPanelActive } from './TidyPersistentTab';
import type { CreatureData, CreatureAction, CreatureTrait, MonsterSpellEntry, MonsterUseLimit, SessionToken } from '../host-api';
import { ABILITY_LABEL, damageLabel, signed } from '../labels';
import { FavoriteAction, ItemsActionBar, TidyItemRow, TidyItemTable, matchesItem, sortItems, useItemTableControls, type ItemTableControls, type ItemColumn } from './TidyItemTable';
import { NpcLegendaries, legendaryPools, hasLairResources, LEGENDARY_ACTIONS_ID } from './NpcLegendaries';

type Uses = NonNullable<SessionToken['uses']>;
type Change = 'spend' | 'restore';
export type NpcSpellEffects = NonNullable<import('../../../../../shared/protocol').IntentData<'monster.cast'>['effects']>;
export interface NpcSpellEffectsHandle { request(): NpcSpellEffects | undefined | null }
export interface NpcSpellTargetRequest { entry: MonsterSpellEntry; effectsRef: RefObject<NpcSpellEffectsHandle | null>; onImmediateChange: (immediate: boolean) => void }
type Cast = (spellId: string, actionId?: string, extraSpellIds?: readonly string[], effects?: NpcSpellEffects) => Promise<string | null>;
export interface NpcSpellActions {
  theme: TidyTheme;
  inspect: (entry: MonsterSpellEntry) => void;
  share?: (entry: MonsterSpellEntry) => void;
  edit?: (entry: MonsterSpellEntry, command: 'edit' | 'duplicate' | 'remove') => void;
  createScroll?: (entry: MonsterSpellEntry) => void;
  endConcentration?: (entry: MonsterSpellEntry) => void;
  canEndConcentration?: (entry: MonsterSpellEntry) => boolean;
  isAggregatePinned?: (rowKey: string) => boolean;
  toggleAggregatePin?: (rowKey: string) => void;
  isPinned?: (rowKey: string) => boolean;
  togglePin?: (rowKey: string, name: string) => void;
  isFavorite?: (rowKey: string) => boolean;
  toggleFavorite?: (rowKey: string, name: string) => void;
}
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
  castBlocked?: string;
  concentration?: { spellId: string; name: string; castingId?: string } | null;
  endConcentration?: () => void;
  concentrationModifier?: number;
  inspectConcentration?: () => void;
  checkConcentration?: (dc: number) => Promise<string | null>;
  renderSpellTargets?: (request: NpcSpellTargetRequest) => ReactNode;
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
const NPC_SPELL_COLUMNS: readonly ItemColumn[] = [
  { key: 'uses', label: 'Usos', widthRems: 5.25, priority: 7 },
  ...SPELL_COLUMNS.map(column => column.key === 'school' ? { ...column, label: <span title='Escola'>Esc.</span> } : column),
];

function npcSpellAvailable(row: SpellRow, resources: ResourceProps, sharedLegendary?: number) {
  const entry = row.entries[0];
  if (!entry) return false;
  const limited = spellUse(entry);
  return resources.canEdit && !!resources.uses && !resources.castBlocked &&
    (limited ? npcUseInfo(limited.limit, limited.id, resources.uses).available !== 0 : true) &&
    (entry.activation !== 'legendary' || sharedLegendary !== 0);
}

function SpellUses({ entry, resources, active, sharedLegendary }: {
  entry: MonsterSpellEntry; resources: ResourceProps; active: boolean; sharedLegendary?: number;
}) {
  const limited = spellUse(entry);
  if (!limited) return entry.activation === 'legendary'
    ? <span className="font-data-medium" title="Recurso compartilhado de ações lendárias">Lend. {sharedLegendary ?? '–'}</span>
    : <span className="font-data-medium" title="À vontade">∞</span>;
  const info = npcUseInfo(limited.limit, limited.id, resources.uses);
  const editable = active && resources.canEdit && !!resources.uses && !resources.pending;
  return <div className="npc-spell-uses flexrow" title={info.text}>
    {resources.canEdit && resources.uses && <button type="button" className="button button-borderless button-icon-only"
      aria-label={'Gastar uso sem conjurar: ' + entry.name} disabled={!editable || info.available === 0 || (entry.activation === 'legendary' && sharedLegendary === 0)}
      onClick={() => resources.onChange(limited.id, 'spend')}><i className="fa-solid fa-minus" aria-hidden="true" /></button>}
    <span className="font-data-medium" aria-label={info.text}>{info.available ?? '–'}/{info.max}</span>
    {resources.canEdit && resources.uses && <button type="button" className="button button-borderless button-icon-only"
      aria-label={'Recuperar uso: ' + entry.name} disabled={!editable || !info.spent}
      onClick={() => resources.onChange(limited.id, 'restore')}><i className="fa-solid fa-plus" aria-hidden="true" /></button>}
  </div>;
}

function NpcCastingDialog({ row, resources, sharedLegendary, theme, onCast, onClose, onInspect }: {
  row: SpellRow; resources: ResourceProps; sharedLegendary?: number; theme: TidyTheme; onCast: Cast; onClose: () => void; onInspect?: (entry: MonsterSpellEntry) => void;
}) {
  const entry = row.entries[0]!;
  const count = row.multi ? entry.action?.count ?? 1 : 1;
  const main = row.entries.find(spell => !spell.replaces) ?? entry;
  const [picked, setPicked] = useState<string[]>(() => Array.from({ length: count }, () => main.spellId));
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const effectsRef = useRef<NpcSpellEffectsHandle>(null);
  const [immediate, setImmediate] = useState(false);
  const choices = picked.slice(0, count).filter(Boolean).map(id => row.entries.find(spell => spell.spellId === id));
  const single = choices.length === 1 ? choices[0] : undefined;
  const valid = choices.length > 0 && choices.every(Boolean) && choices.filter(spell => spell?.replaces).length <= 1;
  const use = spellUse(entry);
  const info = use ? npcUseInfo(use.limit, use.id, resources.uses) : undefined;
  const available = npcSpellAvailable(row, resources, sharedLegendary) && !resources.pending && valid;
  return <InlineSpellCasting spellName={row.name} theme={theme} onClose={onClose}>
    {({ onCancel, onDone, onPendingChange }) => <div className="stack npc-casting-options">
      <p>{entry.action?.name ?? 'Conjuração do bloco'} · {info?.text ?? (entry.activation === 'legendary' ? 'Ação lendária' : 'À vontade')}</p>
      {row.multi ? <>{picked.slice(0, count).map((id, index) => <label key={index}> {index + 1}ª magia
        <select value={id} disabled={pending} onChange={event => setPicked(previous => previous.map((value, i) => i === index ? event.target.value : value))}>
          <option value="">Não conjurar</option>
          {row.entries.map(spell => <option key={spell.spellId} value={spell.spellId}>{spell.name}{spell.replaces ? ' (troca)' : ''}</option>)}
        </select>
      </label>)}<p className="hint">Até {count} magias; no máximo uma troca.</p></> :
        <p>{entry.level === 0 ? 'Truque' : entry.level + 'º círculo'} · {npcSpellTime(entry) ?? '—'} · {entry.presentation?.range ?? '—'} · {npcSpellRoll(entry)}</p>}
      {single && resources.renderSpellTargets && <Fragment key={single.spellId}>{resources.renderSpellTargets({ entry: single, effectsRef, onImmediateChange: setImmediate })}</Fragment>}
      {row.multi && onInspect && <div className="flexrow npc-spell-choice-links">{row.entries.map(spell => <button type="button" className="button button-secondary" key={spell.spellId} onClick={() => onInspect(spell)}>Ver {spell.name}</button>)}</div>}
      {choices.some(spell => spell?.concentration) && resources.concentration && <p role="status">Esta conjuração pode substituir a concentração em {resources.concentration.name}.</p>}
      {resources.castBlocked && <p role="status">{resources.castBlocked}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="flexrow">
        <button type="button" className="button button-secondary" disabled={pending} onClick={onCancel}>Cancelar</button>
        <button type="button" className="button button-primary" disabled={!available || pending} onClick={() => {
          if (!available || inFlight.current) return;
          const [spellId, ...extra] = picked.slice(0, count).filter(Boolean);
          if (!spellId) return;
          const effects = single ? effectsRef.current?.request() : undefined;
          if (effects === null) { setError('Confira os alvos e opções da magia.'); return; }
          inFlight.current = true; setPending(true); setError(undefined); onPendingChange(true);
          void onCast(spellId, entry.action?.id, extra, effects).then(problem => {
            if (problem) setError(problem); else onDone();
          }, (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause))).finally(() => {
            inFlight.current = false; setPending(false); onPendingChange(false);
          });
        }}>{single && immediate ? 'Conjurar e resolver' : 'Conjurar'}</button>
      </div>
    </div>}
  </InlineSpellCasting>;
}

function npcSpellRowKeys(row: SpellRow, controls: ItemTableControls, actions: NpcSpellActions | undefined, menu: boolean) {
  return controls.actionKeys('spell', [
    ...(!actions?.toggleFavorite ? ['usage'] : []),
    ...((controls.tab === 'spellbook' || controls.tab === 'statblock') && controls.canConfigure ? ['section'] : []),
    ...(!row.multi && actions?.toggleFavorite ? ['favorite'] : []),
    ...(actions?.togglePin ? ['pin'] : []),
    ...(menu && actions ? ['menu'] : []),
  ]);
}

function NpcSpellRow({ row, resources, onCast, columns, spellActions, sharedLegendary, controls, rowKeys, actionWidth }: {
  row: SpellRow; resources: ResourceProps; onCast: Cast; columns: readonly ItemColumn[]; controls: ItemTableControls; rowKeys: string[]; actionWidth: number;
  spellActions?: NpcSpellActions; sharedLegendary?: number; onBrowse?: (level: number) => void;
}) {
  const entry = row.entries[0]!;

  const count = row.multi ? entry.action?.count ?? 0 : 1;
  const [chooseSection, setChooseSection] = useState(false);
  const canOrganize = (controls.tab === 'spellbook' || controls.tab === 'statblock') && controls.canConfigure;
  const rowId = 'spell:' + row.key;
  const [expanded, setExpanded] = useState(false);
  const [casting, setCasting] = useState(false);
  const limited = spellUse(entry);
  const info = limited ? npcUseInfo(limited.limit, limited.id, resources.uses) : undefined;
  const panelActive = useTabPanelActive();
  const allowed = panelActive && npcSpellAvailable(row, resources, sharedLegendary) && !resources.pending;
  const [menusEnabled] = useTidySetting('useContextMenu');
  const { openMenu } = useTidyContextMenu();
  useEffect(() => { if (!panelActive) setCasting(false); }, [panelActive]);
  const use = () => { if (allowed) setCasting(true); };
  const latest = useRef({ allowed, panelActive, entry, spellActions, use, resources, info, canOrganize, menusEnabled });
  latest.current = { allowed, panelActive, entry, spellActions, use, resources, info, canOrganize, menusEnabled };
  const menu = (event: MouseEvent<HTMLElement>) => {
    if (!menusEnabled || !panelActive || !spellActions) return;
    const current = () => latest.current.panelActive && latest.current.menusEnabled && latest.current.entry === entry ? latest.current : undefined;
    openMenu(event, buildItemContextMenu({
      canEdit: resources.canEdit || canOrganize || !!spellActions.edit,
      isFavorite: spellActions.isFavorite?.(row.key),
      onToggleFavorite: !row.multi && spellActions.toggleFavorite ? () => current()?.spellActions?.toggleFavorite?.(row.key, row.name) : undefined,
      onChooseSection: canOrganize ? () => { if (current()) setChooseSection(true); } : undefined,
      onInspect: () => { if (current()) { if (row.multi) setExpanded(true); else current()?.spellActions?.inspect(entry); } },
      onEdit: !row.multi && spellActions.edit ? () => current()?.spellActions?.edit?.(entry, 'edit') : undefined,
      onDuplicate: !row.multi && spellActions.edit ? () => current()?.spellActions?.edit?.(entry, 'duplicate') : undefined,
      onDelete: !row.multi && spellActions.edit ? () => current()?.spellActions?.edit?.(entry, 'remove') : undefined,
      onCreateScroll: !row.multi && spellActions.createScroll ? () => current()?.spellActions?.createScroll?.(entry) : undefined,
      onEndConcentration: !row.multi && spellActions.canEndConcentration?.(entry) ? () => {
        const now = current(); if (now?.spellActions?.canEndConcentration?.(entry)) now.spellActions.endConcentration?.(entry);
      } : undefined,
      onSpendUse: limited && resources.canEdit && !resources.pending && info?.available !== 0 ? () => {
        const now = current(); if (now?.resources.canEdit && !now.resources.pending && now.info?.available !== 0) now.resources.onChange(limited.id, 'spend');
      } : undefined,
      onRestoreUse: limited && resources.canEdit && !resources.pending && !!info?.spent ? () => {
        const now = current(); if (now?.resources.canEdit && !now.resources.pending && now.info?.spent) now.resources.onChange(limited.id, 'restore');
      } : undefined,
      aggregatePinned: spellActions.isAggregatePinned?.(row.key),
      aggregatePinLabel: 'Estatísticas',
      onToggleAggregatePin: spellActions.toggleAggregatePin ? () => current()?.spellActions?.toggleAggregatePin?.(row.key) : undefined,
      onUse: allowed ? () => { const now = current(); if (now?.allowed) now.use(); } : undefined,
      useLabel: 'Opções de conjuração', useIcon: 'fas fa-wand-sparkles',
      onDisplayInChat: !row.multi && spellActions.share ? () => current()?.spellActions?.share?.(entry) : undefined,
      isPinned: spellActions.isPinned?.(row.key),
      onTogglePin: spellActions.togglePin ? () => current()?.spellActions?.togglePin?.(row.key, row.name) : undefined,
    }), spellActions.theme);
  };
  const meta = entry.presentation;
  const subtitle = [row.multi ? String(count) + ' magias por ação' : entry.action?.name, (columns.some(column => column.key === 'uses') ? '' : info?.text ?? (entry.activation === 'legendary' ? 'Ação lendária' : 'À vontade')), meta?.componentNote, entry.note].filter(Boolean).join(' • ');
  const marker = row.multi ? 'Conjuração múltipla' : limited ? 'Uso limitado do bloco' : entry.activation === 'legendary' ? 'Ação lendária' : 'À vontade';
  return <><TidyItemRow id={row.key} kind="spell" className="spellbook-entry cannot-prepare" name={row.name}
    icon={row.multi ? 'spell' : schoolIcon(meta?.school ?? '') ?? 'spell'} artwork={row.multi ? undefined : <NpcSpellArtwork entry={entry} />} subtitle={subtitle}
    expanded={expanded} onExpand={() => setExpanded(value => !value)}
    onUse={allowed ? use : undefined} iconExpands={false} useLabel={'Opções de conjuração: ' + row.name} useExpanded={casting} useIcon="fa-solid fa-wand-sparkles"
    onContextMenu={menusEnabled && spellActions ? menu : undefined}
    columns={columns} cell={column => {
      if (column === 'uses') return <SpellUses entry={entry} resources={resources} active={panelActive} sharedLegendary={sharedLegendary} />;
      const key = SPELL_COLUMNS.find(item => item.key === column)?.key;
      if (!key) return null;
      const value = key === 'castingTime' ? npcSpellTime(entry)
        : row.multi ? undefined : key === 'roll' ? npcSpellRoll(entry) : meta?.[key];
      return <SpellCellValue column={key} value={value ?? '-'} concentration={!row.multi && entry.concentration}
        ritual={!row.multi && meta?.ritual} materials={meta?.materials} />;
    }}
    summary={row.multi ? <div className="flexcol">
      <p>Até {count} magias por ação; no máximo uma das opções de substituição.</p>
      {spellActions && <div className="flexrow npc-spell-choice-links">{row.entries.map(spell => <button key={spell.spellId} type="button" className="button button-secondary"
        onClick={() => spellActions.inspect(spell)}>Ver {spell.name}</button>)}</div>}
    </div> : <>
      {entry.note && <p className="font-label-medium">{entry.note}</p>}
      <ItemReferenceDescription text={meta?.body ?? (entry.structured ? 'Resolução pelo Host; escolha os alvos no fluxo de combate.' : 'Resolução manual pelo mestre.')} conditions={meta?.conditionReferences} />
    </>}
    actionWidthRems={actionWidth}
    actions={<RowActionsColumn keys={rowKeys} renderers={{
      usage: () => <TidyTooltip content={marker} renderTrigger={trigger => <span {...trigger} className="spellbook-preparation-marker" role="img" tabIndex={0} aria-label={marker}>
        <i className={'spell-row-icon fa-solid ' + (limited ? 'fa-hourglass-half' : entry.activation === 'legendary' ? 'fa-dungeon' : 'fa-infinity')} aria-hidden="true" />
      </span>} />,
      section: () => <SectionAssignmentAction controls={controls} id={rowId} name={row.name} />,
      favorite: () => <FavoriteAction active={spellActions?.isFavorite?.(row.key) ?? false} toggle={() => spellActions?.toggleFavorite?.(row.key, row.name)} />,
      pin: () => <TooltipButton type="button" className="button button-borderless button-icon-only"
        aria-label={(spellActions?.isPinned?.(row.key) ? 'Desafixar ' : 'Fixar ') + row.name} aria-pressed={spellActions?.isPinned?.(row.key) ?? false}
        disabled={!panelActive} onClick={() => spellActions?.togglePin?.(row.key, row.name)}>
        <i className={(spellActions?.isPinned?.(row.key) ? 'fa-solid color-text-gold ' : 'fa-solid color-text-disabled ') + 'fa-thumbtack'} aria-hidden="true" />
      </TooltipButton>,
      menu: () => <TidyMenuButton tooltip className="tidy-table-button button button-borderless button-icon-only"
        aria-label={'Menu da magia: ' + row.name} title="Menu da magia" onClick={menu}><i className="fa-solid fa-ellipsis-vertical" aria-hidden="true" /></TidyMenuButton>,
    }} />} />
    {casting && panelActive && <NpcCastingDialog row={row} resources={resources} sharedLegendary={sharedLegendary} theme={spellActions?.theme ?? 'theme-dark'}
      onCast={onCast} onClose={() => setCasting(false)} onInspect={spellActions?.inspect} />}
    {chooseSection && panelActive && canOrganize && <SectionAssignmentPicker controls={controls} id={rowId} name={row.name} initialTheme={spellActions?.theme}
      onClose={() => setChooseSection(false)} />}
  </>;
}

function SpellTable({ section, controls, resources, onCast, spellActions, sharedLegendary, onBrowse }: {
  section: ReturnType<typeof spellSections>[number]; controls: ItemTableControls; resources: ResourceProps; onCast: Cast;
  spellActions?: NpcSpellActions; sharedLegendary?: number; onBrowse?: (level: number) => void;
}) {
  const [menusEnabled] = useTidySetting('useContextMenu');
  const panelActive = useTabPanelActive();
  const keys = (row: SpellRow) => npcSpellRowKeys(row, controls, spellActions, menusEnabled && panelActive);
  const actionWidth = getRowActionWidthRems(section.rows, keys, onBrowse ? ['browse'] : []);
  return <TidyItemTable sectionKey={section.key} title={section.title} rows={section.rows}
    controls={controls} className="spell-section" columns={NPC_SPELL_COLUMNS} minPrimaryRems={11}
    headerActions={onBrowse && <TooltipButton type="button" className="tidy-table-button button button-borderless button-icon-only"
      aria-label={'Buscar no compêndio: ' + section.title} onClick={() => onBrowse(section.rows[0]?.level ?? 0)}><i className="fas fa-search" aria-hidden="true" /></TooltipButton>}
    actionWidthRems={actionWidth}
    renderRow={(row, visible) => <NpcSpellRow key={row.key} row={row} resources={resources} onCast={onCast}
      columns={visible} spellActions={spellActions} sharedLegendary={sharedLegendary} controls={controls} rowKeys={keys(row)} actionWidth={actionWidth} />} />;
}
function filteredSpells(spells: readonly MonsterSpellEntry[], controls: ItemTableControls, filters: SpellFilterChoices = {}, available?: (row: SpellRow) => boolean, sections = spellSections(spells)) {
  return sections.map(section => ({ ...section, rows: sortItems(
    section.rows.filter(row => (!available || available(row)) &&
      row.entries.some(entry => npcMatchesSpellFilters(entry, filters)) &&
      matchesItem(controls.search, row.name, ...row.entries.flatMap(entry => [entry.name, entry.note ?? '', entry.presentation?.body ?? '', entry.presentation?.school ?? '']))),
    controls.sort, row => row.name,
  ) })).filter(section => section.rows.length > 0);
}

function NpcSpellcastingFooter({ spells, resources, onBrowse, theme }: { spells: readonly MonsterSpellEntry[]; resources: ResourceProps; onBrowse?: () => void; theme: TidyTheme }) {
  const profiles = npcSpellcastingProfiles(spells);
  const [compact, setCompact] = useState(true);
  const [checking, setChecking] = useState(false);
  const [dc, setDc] = useState(10);
  const [checkError, setCheckError] = useState<string>();
  const checkingRef = useRef(false);
  const active = useTabPanelActive();
  const concentrationKey = resources.concentration ? JSON.stringify([resources.concentration.spellId, resources.concentration.castingId]) : undefined;
  useEffect(() => { setChecking(false); }, [active, concentrationKey]);
  if (!profiles.length && !resources.concentration && !onBrowse) return null;
  return <div className="sheet-footer spellbook-footer flexrow">
    <div className={'sheet-footer-left spellcasting-cards flexcol' + (compact ? ' compact' : '')}>
      {profiles.flatMap(profile => [false, true].map(small => <div key={profile.id + String(small)} className={'spellcasting-class-card primary flexrow' + (small ? ' compact' : '')} data-ability={profile.ability}>
        <div className="header flexshrink">
          <button type="button" className="unbutton name font-title-small" aria-expanded={!compact} onClick={() => setCompact(value => !value)}>{profiles.length === 1 ? "Conjuração NPC" : profile.sources.join(" / ")}</button>
          <i className="fa-solid fa-chess-queen primary-icon color-text-gold-emphasis" aria-hidden="true" />
        </div>
        <div className="info pills flex1">
          <div className="spellcasting-ability pill pill-medium" title={ABILITY_LABEL[profile.ability].long + ": " + signed(profile.modifier)}><span className="label font-label-medium color-text-gold">{small ? ABILITY_LABEL[profile.ability].short : ABILITY_LABEL[profile.ability].long}</span><span className="font-data-medium">{signed(profile.modifier)}</span></div>
          <div className="attack pill pill-medium" title={"Ataque mágico do bloco: " + signed(profile.attackBonus) + " · " + profile.sources.join(" / ")}><span className="label font-label-medium color-text-lighter">Ataque</span><span className="font-data-medium">{signed(profile.attackBonus)}</span></div>
          <div className="save pill pill-medium" title={"CD publicada pelo Host: " + profile.saveDc + " · " + profile.sources.join(" / ")}><span className="label font-label-medium color-text-lighter">CD</span><span className="font-data-medium">{profile.saveDc}</span></div>
        </div>
      </div>))}
    </div>
    {onBrowse && <TooltipButton type="button" className="button button-primary button-icon-only" aria-label="Buscar magias no compêndio" onClick={onBrowse}><i className="fas fa-search" aria-hidden="true" /></TooltipButton>}
    {resources.concentration && <div className="sheet-footer-right npc-active-concentration flexrow" title={'Concentração: ' + resources.concentration.name}>
      <i className="fa-solid fa-head-side-brain color-text-gold" aria-hidden="true" />
      <span className="font-label-medium">Concentração: {resources.concentration.name}</span>
      {resources.checkConcentration && <TooltipButton type="button" className="button button-secondary button-icon-only"
        disabled={resources.pending || !!resources.castBlocked} aria-label="Teste de concentração" title="Teste de concentração" onClick={() => { setDc(10); setCheckError(undefined); setChecking(true); }}><i className="fas fa-dice-d20" aria-hidden="true" /></TooltipButton>}
      {resources.inspectConcentration && <TooltipButton type="button" className="button button-borderless" aria-label="Ver conta da concentração" title="Ver conta da concentração" onClick={resources.inspectConcentration}>{resources.concentrationModifier === undefined ? '?' : signed(resources.concentrationModifier)}</TooltipButton>}
      {resources.endConcentration && <TooltipButton type="button" className="button button-secondary button-icon-only" disabled={resources.pending}
        aria-label="Encerrar concentração" title="Encerrar concentração" onClick={resources.endConcentration}><i className="fa-solid fa-times" aria-hidden="true" /></TooltipButton>}
    </div>}
    {active && checking && resources.concentration && resources.checkConcentration && <InlineSpellCasting spellName="Teste de concentração" theme={theme} onClose={() => setChecking(false)}>
      {({ onCancel, onDone, onPendingChange }) => <div className="stack">
        <p>{resources.concentration?.name} · Salvaguarda de Constituição {resources.concentrationModifier === undefined ? '' : signed(resources.concentrationModifier)}</p>
        <label>CD<input type="number" min={10} max={30} value={dc} onChange={event => setDc(event.target.valueAsNumber)} /></label>
        {checkError && <p role="alert">{checkError}</p>}
        <div className="flexrow"><button type="button" className="button button-secondary" disabled={resources.pending} onClick={onCancel}>Cancelar</button>
          <button type="button" className="button button-primary" disabled={resources.pending || !Number.isInteger(dc) || dc < 10 || dc > 30 || !!resources.castBlocked}
            onClick={() => {
              if (checkingRef.current || !resources.checkConcentration) return;
              checkingRef.current = true; onPendingChange(true);
              void resources.checkConcentration(dc).then(error => { if (error) setCheckError(error); else onDone(); }, (cause: unknown) => setCheckError(String(cause))).finally(() => { checkingRef.current = false; onPendingChange(false); });
            }}>Rolar salvaguarda</button></div>
      </div>}
    </InlineSpellCasting>}
  </div>;
}
/** NpcStatblockTab.svelte + StatblockTables.svelte. Catalog rows are not
 * embedded documents: no add/delete/drag actions or fictional item activities. */
export function NpcStatblockContents({ creature, spells, sheetId, resources, onCast, canSetLair, onLair, combatActions, execute, spellActions }: {
  creature: CreatureData; spells: readonly MonsterSpellEntry[]; sheetId: string; resources: ResourceProps; onCast: Cast;
  canSetLair: boolean; onLair: (inside: boolean) => void;
  combatActions?: NpcCombatActions; execute: NpcCombatActionRequest['execute'];
  spellActions?: NpcSpellActions;
}) {
  const controls = useItemTableControls(sheetId, 'statblock');
  const panelActive = useTabPanelActive();
  const [activeAction, selectAction] = useState<string | null>(null);
  if (!panelActive && activeAction !== null) selectAction(null);
  const allFeatures = featureSections(creature);
  const allSpells = spellSections(spells);
  const showLegendary = legendaryPools(creature).length > 0 || hasLairResources(creature);
  const sharedLegendary = legendaryPools(creature, resources.uses).find(pool => pool.id === LEGENDARY_ACTIONS_ID)?.remaining;
  const pins = useNpcSpellPins({ spells, sheetId, tab: 'statblock', controls, resources, onCast, spellActions, sharedLegendary });
  const features = allFeatures.map(section => ({ ...section, rows: sortItems<Feature>(
    section.rows.filter(row => matchesItem(controls.search, row.name, row.description ?? '', publishedDetails(row))),
    controls.sort, row => row.name,
  ) })).filter(section => section.rows.length > 0);
  const assigned = applyCustomSections(allSpells, 'spell', controls.customSections.assignments, row => 'spell:' + row.key);
  const spellGroups = filteredSpells(spells, controls, {}, undefined, assigned);
  const entries = [
    ...features.map(section => ({ key: section.key, render: () => <TidyItemTable
      sectionKey={section.key} title={section.title} rows={section.rows} controls={controls} columns={FEATURE_COLUMNS}
      actionWidthRems={resources.canEdit && resources.uses ? 6 : 0}
      renderRow={(feature, columns) => <NpcFeatureRow key={feature.id} feature={feature} sectionKey={section.key}
        columns={columns} resources={resources} sharedLegendary={sharedLegendary}
        combatActions={combatActions} execute={execute} activeAction={activeAction} selectAction={selectAction} />} /> })),
    ...spellGroups.map(section => ({ key: section.key, render: () => <SpellTable section={section} controls={controls} resources={resources} onCast={onCast} spellActions={pins.actions} sharedLegendary={sharedLegendary} /> })),
  ];
  const visible = controls.orderSections(entries);
  if (activeAction !== null && (!combatActions?.actionIds.includes(activeAction) || !resources.canEdit || !features.some(section =>
    !controls.collapsed.has(section.key) && !controls.layout.sections.hidden.includes(section.key) && section.rows.some(row => row.id === activeAction)))) selectAction(null);
  return <>
    <ItemsActionBar controls={controls} sectionKeys={entries.map(section => section.key)}
      configSections={[...(showLegendary ? [{ key: LEGENDARIES_SECTION, label: 'Recursos lendários' }] : []),
        ...[...allFeatures, ...assigned].map(section => ({ key: section.key, label: section.title }))]}
      placeholder="Buscar traços, ações e magias…" />
    <div className="tab-content">{pins.content}
      {resources.castBlocked && <p role="status" className="font-default-small color-text-lighter">Não pode conjurar: {resources.castBlocked}.</p>}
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

function useNpcSpellPins({ spells, sheetId, tab, controls, resources, onCast, spellActions, sharedLegendary }: {
  spells: readonly MonsterSpellEntry[]; sheetId: string; tab: 'spellbook' | 'statblock'; controls: ItemTableControls;
  resources: ResourceProps; onCast: Cast; spellActions?: NpcSpellActions; sharedLegendary?: number;
}) {
  const [menusEnabled] = useTidySetting('useContextMenu');
  const { openMenu } = useTidyContextMenu();
  const panelActive = useTabPanelActive();
  const legacyPins = useSheetPins('npc-spellbook:' + sheetId);
  const favorites = useSheetPins('npc-spellbook-favorites:' + sheetId);
  const store = useTidySettingsStore();
  const [allPreferences] = useTidySetting('tabPinPreferences');
  const [configurePins, setConfigurePins] = useState(false);
  const [castPin, setCastPin] = useState<string>();
  useEffect(() => { if (!panelActive) setCastPin(undefined); }, [panelActive]);
  const key = tabPinScope(store.scope?.campaignId ?? '', store.scope?.playerId ?? '', 'npc:' + sheetId, tab);
  const aggregateKey = tabPinScope(store.scope?.campaignId ?? '', store.scope?.playerId ?? '', 'npc:' + sheetId, 'statblock');
  const favoriteIds = new Set(tab === 'spellbook' ? [...legacyPins.pins, ...favorites.pins].map(pin => pin.id) : []);
  const pinId = (rowKey: string) => 'spell:' + rowKey;
  const preferences = effectiveTabPins(Object.hasOwn(allPreferences, key) ? allPreferences[key] : undefined, favoriteIds);
  const rowsByPin = new Map(npcSpellRows(spells).map(row => [pinId(row.key), row]));
  const pinnedRows = preferences.flatMap(pin => {
    const row = rowsByPin.get(pin.id);
    return row && matchesItem(controls.search, row.name, pin.alias ?? '') ? [{ pin, row }] : [];
  });
  const updatePins = (change: (rows: TabPinPreference[]) => TabPinPreference[]) => {
    if (!panelActive) return;
    const prefs = store.get('tabPinPreferences');
    const current = effectiveTabPins(Object.hasOwn(prefs, key) ? prefs[key] : undefined, favoriteIds);
    store.set('tabPinPreferences', { ...prefs, [key]: change(current) });
  };
  const pinIds = pinnedRows.map(({ pin }) => pin.id);
  const canReorderPin = (id: string, target: string) => panelActive && id !== target && pinIds.includes(id) && pinIds.includes(target);
  const movePin = (id: string, target: string, position: 'before' | 'after') => {
    if (canReorderPin(id, target)) updatePins(current => reorderTabPins(current, id, target, position));
  };
  const reorder = useListReorder(JSON.stringify([key, panelActive, pinIds, preferences.map(pin => pin.id)]), canReorderPin, movePin);
  const livePin = useRef({ panelActive, menusEnabled, key, pinnedRows });
  livePin.current = { panelActive, menusEnabled, key, pinnedRows };
  const stepPin = (id: string, direction: -1 | 1) => {
    const now = livePin.current;
    if (!now.panelActive || now.key !== key) return;
    const index = now.pinnedRows.findIndex(({ pin }) => pin.id === id);
    const target = index >= 0 ? now.pinnedRows[index + direction]?.pin.id : undefined;
    if (target) updatePins(current => reorderTabPins(current, id, target, direction === -1 ? 'before' : 'after'));
  };
  const actions = spellActions ? {
    ...spellActions,
    isFavorite: tab === 'spellbook' ? (rowKey: string) => favorites.isPinned(pinId(rowKey)) : undefined,
    toggleFavorite: tab === 'spellbook' ? (rowKey: string, name: string) => { if (panelActive) favorites.togglePin({ id: pinId(rowKey), kind: 'spell', label: name }); } : undefined,
    isAggregatePinned: tab === 'spellbook' ? (rowKey: string) => (allPreferences[aggregateKey] ?? []).some(pin => pin.id === pinId(rowKey)) : undefined,
    toggleAggregatePin: tab === 'spellbook' ? (rowKey: string) => {
      if (!panelActive) return;
      const prefs = store.get('tabPinPreferences');
      const current = prefs[aggregateKey] ?? [];
      const id = pinId(rowKey);
      store.set('tabPinPreferences', { ...prefs, [aggregateKey]: current.some(pin => pin.id === id) ? current.filter(pin => pin.id !== id) : [...current, { id }] });
    } : undefined,
    isPinned: (rowKey: string) => preferences.some(pin => pin.id === pinId(rowKey)),
    togglePin: (rowKey: string) => updatePins(current => current.some(pin => pin.id === pinId(rowKey)) ?
      current.filter(pin => pin.id !== pinId(rowKey)) : [...current, { id: pinId(rowKey) }]),
  } : undefined;
  return { actions, configButton: <>      {actions && <TooltipButton type="button" className="button button-secondary button-icon-only" aria-label="Configurar fixados" aria-expanded={configurePins}
        onClick={() => setConfigurePins(value => !value)}><i className="fas fa-thumbtack" aria-hidden="true" /></TooltipButton>}
</>, content: <>      {actions && configurePins && <fieldset className="npc-pin-config flexcol"><legend>Fixados nesta aba</legend>
        {[...rowsByPin].map(([id, row]) => {
          const preference = preferences.find(pin => pin.id === id);
          const index = preferences.findIndex(pin => pin.id === id);
          return <div key={id} className="flexcol">
            <label><input type="checkbox" checked={!!preference} onChange={() => actions.togglePin(row.key)} /> {row.name}</label>
            {preference && <div className="flexrow">
              <input aria-label={'Apelido de ' + row.name} value={preference.alias ?? ''} maxLength={128} onChange={event => updatePins(current => current.map(pin => pin.id === id ? { ...pin, alias: event.target.value } : pin))} />
              <select aria-label={'Contador de ' + row.name} value={preference.resource ?? 'default'} onChange={event => updatePins(current => current.map(pin => pin.id === id ? { ...pin, resource: event.target.value === 'none' ? 'none' : 'default' } : pin))}>
                <option value="default">Usos</option><option value="none">Sem contador</option>
              </select>
              <button type="button" aria-label={'Mover acima: ' + row.name} disabled={index <= 0} onClick={() => updatePins(current => {
                const previous = current[current.findIndex(pin => pin.id === id) - 1]; return previous ? reorderTabPins(current, id, previous.id, 'before') : current;
              })}>↑</button>
              <button type="button" aria-label={'Mover abaixo: ' + row.name} disabled={index >= preferences.length - 1} onClick={() => updatePins(current => {
                const next = current[current.findIndex(pin => pin.id === id) + 1]; return next ? reorderTabPins(current, id, next.id, 'after') : current;
              })}>↓</button>
            </div>}
          </div>;
        })}
        <button type="button" className="button button-secondary" disabled={!Object.hasOwn(allPreferences, key)} onClick={() => {
          const prefs = { ...store.get('tabPinPreferences') };
          delete prefs[key]; store.set('tabPinPreferences', prefs);
        }}>Voltar a herdar favoritos</button>
      </fieldset>}
      {actions && pinnedRows.length > 0 && <ReorderList {...reorder.list}><div className="sheet-pins" data-tidy-sheet-part="sheet-pins">
        {pinnedRows.flatMap(({ pin, row }) => {
          const entry = row.entries[0];
          if (!entry) return [];
          const limited = spellUse(entry);
          const info = limited ? npcUseInfo(limited.limit, limited.id, resources.uses) : undefined;
          const canCast = panelActive && npcSpellAvailable(row, resources, sharedLegendary) && !resources.pending;
          const menu = (event: Parameters<typeof openMenu>[0]) => {
            const current = () => {
              const now = livePin.current;
              return now.panelActive && now.menusEnabled && now.key === key ? now.pinnedRows.find(item => item.pin.id === pin.id) : undefined;
            };
            if (!current()) return;
            const index = pinIds.indexOf(pin.id);
            openMenu(event, [...buildFavoriteContextMenu({ pin: true,
              onInspect: () => { const value = current(); if (value?.row.multi) setCastPin(pin.id); else if (value?.row.entries[0]) actions.inspect(value.row.entries[0]); },
              onUse: canCast ? () => { if (current()) setCastPin(pin.id); } : undefined,
              onRemoveFavorite: () => { if (current()) actions.togglePin(row.key); },
            }), ...(index > 0 ? [{ id: 'up', label: 'Mover para cima', icon: 'fas fa-arrow-up', group: 'organize', onSelect: () => { if (current()) stepPin(pin.id, -1); } }] : []),
              ...(index < pinIds.length - 1 ? [{ id: 'down', label: 'Mover para baixo', icon: 'fas fa-arrow-down', group: 'organize', onSelect: () => { if (current()) stepPin(pin.id, 1); } }] : [])], actions.theme);
          };
          return [<ReorderRow key={pin.id} id={pin.id} name={pin.alias || row.name} kind="favorite" enabled={panelActive && pinIds.length > 1}
            position={reorder.hover?.id === pin.id ? reorder.hover.position : undefined} className="sheet-pin" data-pin-id={pin.id}
            onContextMenu={menu} onKeyDown={event => {
              if (menusEnabled && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) { rowMenuKeyboard(event, menu); return; }
              if (event.target === event.currentTarget && event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                event.preventDefault(); event.stopPropagation(); stepPin(pin.id, event.key === 'ArrowUp' ? -1 : 1);
              }
            }}>
            <div className="pin-document-image"><TooltipButton type="button" className="tidy-table-row-use-button" aria-label={'Conjurar fixada: ' + entry.name} disabled={!canCast}
              onClick={() => setCastPin(pin.id)}><NpcSpellArtwork entry={entry} />
              <span className="roll-prompt"><i className="fas fa-wand-sparkles" aria-hidden="true" /></span>
            </TooltipButton></div>
            <div className="pin-details">
              <div className="pin-name-container flexrow"><button type="button" className="button button-borderless font-label-medium pin-name truncate flex1"
                onClick={() => { if (row.multi) setCastPin(pin.id); else actions.inspect(entry); }}>{pin.alias?.trim() || entry.name}</button></div>
                            {pin.resource !== 'none' && <div className="pin-counter"><span className="font-data-medium">{pinCounter(pin, { defaultValue: info ? String(info.available ?? '–') + '/' + String(info.max) : entry.activation === 'legendary' ? String(sharedLegendary ?? '–') : '∞' })}</span></div>}
            </div>
            <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Desafixar magia: ' + entry.name}
              onClick={() => actions.togglePin(row.key)}><i className="fa-solid fa-thumbtack" aria-hidden="true" /></TooltipButton>
          </ReorderRow>];
        })}
      </div></ReorderList>}
    {panelActive && castPin && rowsByPin.has(castPin) && <NpcCastingDialog row={rowsByPin.get(castPin)!} resources={resources} sharedLegendary={sharedLegendary} theme={spellActions?.theme ?? 'theme-dark'} onCast={onCast} onClose={() => setCastPin(undefined)} onInspect={spellActions?.inspect} />}
</> };
}

export function NpcSpellbookContents({ creature, spells, sheetId, resources, onCast, spellActions, loadCatalog, controls }: {
  creature: CreatureData; spells: readonly MonsterSpellEntry[]; sheetId: string; resources: ResourceProps; onCast: Cast;
  spellActions?: NpcSpellActions;
  loadCatalog?: LoadNpcSpellCatalog; controls: ItemTableControls;
}) {
  const [catalogLevel, setCatalogLevel] = useState<number>();
  const [filters, setFilters] = useState<SpellFilterChoices>({});
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const sharedLegendary = legendaryPools(creature, resources.uses).find(pool => pool.id === LEGENDARY_ACTIONS_ID)?.remaining;
  const pins = useNpcSpellPins({ spells, sheetId, tab: 'spellbook', controls, resources, onCast, spellActions, sharedLegendary });
  const actions = pins.actions;
  const panelActive = useTabPanelActive();
  const assigned = applyCustomSections(spellSections(spells), 'spell', controls.customSections.assignments, row => 'spell:' + row.key);
  const groups = controls.orderSections(appendGlobalSections(filteredSpells(spells, controls, filters,
    onlyAvailable ? row => npcSpellAvailable(row, resources, sharedLegendary) : undefined, assigned),
    'spell', controls.emptyGlobalSections, !controls.search.trim() && !hasSpellFilters(filters) && !onlyAvailable));
  return <>
    <ItemsActionBar controls={controls} sectionKeys={groups.map(section => section.key)}
      configSections={assigned.map(section => ({ key: section.key, label: section.title }))} configTab="npc-spellbook" placeholder="Buscar magias.">
      <SpellbookFilters filters={filters} onChange={setFilters} hasRitual={spells.some(spell => spell.presentation?.ritual)} hasPreparation={false} />
      {pins.configButton}
      {resources.canEdit && <button type="button" className={'button button-secondary button-toggle' + (onlyAvailable ? ' active' : '')}
        aria-pressed={onlyAvailable} onClick={() => setOnlyAvailable(value => !value)}>Pode conjurar</button>}
    </ItemsActionBar>
    <div className="tab-content">
      {resources.castBlocked && <p role="status" className="font-default-small color-text-lighter">Não pode conjurar: {resources.castBlocked}.</p>}
      {pins.content}
      <div className="tidy-table-container">
      {groups.length === 0 && <div className="empty-state-container empty-state-description">Nenhuma magia visível.</div>}
      {groups.map(section => <SpellTable key={section.key} section={section} controls={controls} resources={resources} onCast={onCast}
        spellActions={actions} sharedLegendary={sharedLegendary} onBrowse={loadCatalog ? setCatalogLevel : undefined} />)}
    </div></div>
    <NpcSpellcastingFooter spells={spells} resources={resources} theme={spellActions?.theme ?? 'theme-dark'} onBrowse={loadCatalog ? () => setCatalogLevel(1) : undefined} />
    {loadCatalog && groups.length === 0 && <button type="button" className="button button-secondary" onClick={() => setCatalogLevel(1)}>Buscar no compêndio</button>}
    {panelActive && catalogLevel !== undefined && loadCatalog && <NpcSpellCatalog load={loadCatalog} initialLevel={catalogLevel} theme={spellActions?.theme ?? 'theme-dark'} onClose={() => setCatalogLevel(undefined)} />}
    {!!spells.length && <p className="npc-spellbook-note font-default-small color-text-lighter">Usos do bloco, sem espaços ou preparação. Componentes e rituais são referências do compêndio; valem as ressalvas publicadas da criatura.</p>}
  </>;
}