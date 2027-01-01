import { useMeasurements } from '../../../store/measurements';
import { SpellMaterialSupplies } from '../components/SpellMaterialSupplies';
import { confirmAction } from '../../../store/confirm';
import { TooltipButton } from '../tooltips/TooltipButton';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { spellItemReference, spellRowRoll } from '../features/character-item-reference';
import { useTabPanelAttributes, useTabPanelActive } from '../components/TidyPersistentTab';
import { applyCustomSections, appendGlobalSections } from '../features/custom-item-sections';
import { SectionAssignmentAction, SectionAssignmentPicker } from '../components/SectionAssignmentAction';
import { RowActionsColumn } from '../components/RowActionsColumn';
import { RowExtensionActions } from '../components/RowExtensionActions';
import { buildRowExtensionItems, characterRowCommandContext, emptyRowExtensionItems, type RowExtensionItems } from '../extensions/row-commands';
import { resolveRowActions, getRowActionWidthRems, SPELL_ROW_ACTIONS } from '../features/row-actions';
import { SheetPins } from '../components/SheetPins';
import { spellCastingDisplay } from '../../../spell-casting-fields';
import { SpellCastingTimeCell, SpellComponentsCell } from '../components/CombatRowPresentation';
import { GameIcon } from '../components/GameIcon';
import { FavoriteAction, ItemsActionBar, TidyItemRow, TidyItemTable, matchesItem, useItemTableControls, type ItemTableControls, type ItemColumn } from '../components/TidyItemTable';
import { createPortal } from 'react-dom';
import { DocumentSheetDialog } from '../applications/Dialogs';
import { useRef, useState, type ReactNode } from 'react';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { TidyMenuButton } from '../context-menu/TidyMenuButton';
import { useTidySetting } from '../settings/store';
import { buildItemContextMenu } from '../context-menu/builders';
import { useInlineSpellCasting } from '../features/use-inline-spell-casting';
import { canCastSpellRow, spellCastRowKey } from '../spell-casting-row';
import { InlineSpellCasting } from '../components/InlineSpellCasting';
import { SpellSlotTracker } from '../components/SpellSlotTracker';
import { SpellbookFilters } from '../components/SpellbookFilters';
import { spellSlotPools, assignSpellSlotHeaders, groupSpellbookByCircle, spellbookCircleLevel, spellSlotSectionKey, spellSlotIntent, type SpellSlotPool } from '../spell-slots';
import { ABILITY_LABEL, nameOf, signed } from '../labels';
import { spellbookSections, spellChatMessage, spellDescription, spellPreparationPresentation, spellPreparationClass, type PreparationClass, toggleWizardPreparation, wizardPreparationLimit, wizardPreparationSelection, hasSpellFilters, type SpellFilterChoices, type SpellFilterQuery, type SpellSort, type SpellbookSection } from '../spellbook';
import type { TidyCharacterContext } from '../types';
export const SPELL_COLUMNS = [
  { key: 'components', label: 'Componentes', widthRems: 5.625, priority: 6 },
  { key: 'school', label: <i className="fas fa-cauldron" title="Escola" aria-label="Escola" />, widthRems: 2.5, priority: 2 },
  { key: 'castingTime', label: 'Tempo', widthRems: 4, priority: 5 },
  { key: 'target', label: 'Alvo', widthRems: 5, priority: 1 },
  { key: 'range', label: 'Alcance', widthRems: 5, priority: 4 },
  { key: 'roll', label: 'Rolagem', widthRems: 3.125, priority: 3 },
] as const satisfies readonly ItemColumn[];

const SCHOOL_ICONS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation'] as const;
type SchoolIcon = typeof SCHOOL_ICONS[number];
const SCHOOL_ALIASES: Readonly<Record<string, SchoolIcon>> = { abj: 'abjuration', con: 'conjuration', div: 'divination', enc: 'enchantment', evo: 'evocation', ill: 'illusion', nec: 'necromancy', trs: 'transmutation' };
export function schoolIcon(value: string): SchoolIcon | undefined {
  const key = value.trim().toLowerCase();
  return SCHOOL_ICONS.find(school => school === key) ?? (Object.hasOwn(SCHOOL_ALIASES, key) ? SCHOOL_ALIASES[key] : undefined);
}

export function SpellCellValue({ column, value, concentration, ritual, materials }: {
  column: typeof SPELL_COLUMNS[number]['key'];
  value: string;
  concentration: boolean | undefined;
  ritual: boolean | undefined;
  materials?: string;
}) {
  useMeasurements();
  if (column === 'school') {
    const icon = schoolIcon(value);
    return icon ? <TidyTooltip content={value} renderTrigger={trigger => <span {...trigger} className="spell-school-icon" role="img" aria-label={value} tabIndex={0}><GameIcon name={icon} /></span>} /> : value;
  }
  if (column === 'components') return <SpellComponentsCell value={value === '—' ? '' : value} concentration={concentration} ritual={ritual} materials={materials} />;
  if (column === 'castingTime') return <SpellCastingTimeCell time={value} compact />;
  if (column === 'range') return <span title={value}>{spellCastingDisplay('range',value)}</span>;
  return value;
}

export function SpellbookTab({ ctx }: { ctx: TidyCharacterContext }) {
  const panel = useTabPanelAttributes('spellbook');
  const panelActive = useTabPanelActive();
  const { sheet, sheetView, canEdit, setDetail, slots } = ctx;
  const { names } = sheetView;
  const controls = useItemTableControls(ctx.character.id, 'spellbook', 'character', ctx.canEdit && ctx.unlocked);
  const [filters, setFilters] = useState<SpellFilterChoices>({});
  const [onlyCastable, setOnlyCastable] = useState(false);
  const sort: SpellSort = controls.sort === 'name' ? 'name' : 'level';
  const [showSlotDrawer, setShowSlotDrawer] = useState(false);
  const [showCastPicker, setShowCastPicker] = useState(false);
  const [compactCastingCards, setCompactCastingCards] = useState(true);
  const [selectedSpellId, setSelectedSpellId] = useState<string | undefined>();
  const casting = sheet.spellcasting;
  const { classes, granted } = casting;
  const hasAnyMagic = classes.length > 0 || granted.length > 0 || !!casting.castable?.length || spellSlotPools(casting, ctx.character.spellSlotsSpent).length > 0;
  const hasSlotControls = canEdit && hasAnyMagic && (
    slots.concentrationControl !== undefined || slots.spellSlotsControl !== undefined || slots.castSpellForm !== undefined
  );
  if (!panelActive || !hasSlotControls) {
    if (showSlotDrawer) setShowSlotDrawer(false);
    if (showCastPicker) setShowCastPicker(false);
    if (selectedSpellId !== undefined) setSelectedSpellId(undefined);
  }
  const allSections = characterSpellSections(ctx, {...controls, search:''}, 'all', sort, true);
  const sections = characterSpellSections(ctx, controls, filters, sort, true, onlyCastable);
  const hasRitual = allSections.some(section => section.rows.some(row => row.ritual !== undefined));
  const rowCasting = useInlineSpellCasting(ctx, controls, sections);
  const onCastRow = (key: string) => {
    setShowSlotDrawer(false);
    setShowCastPicker(false);
    setSelectedSpellId(undefined);
    rowCasting.toggle(key);
  };
  const hasPreparation = classes.some(sc => sc.preparedSpellIds !== undefined);

  return (
    <div {...panel}>
      <ItemsActionBar controls={controls} sectionKeys={sections.map(section => section.key)} configSections={allSections.map(section => ({key:section.key,label:section.title}))} placeholder="Filtrar magias…">
        <SpellbookFilters filters={filters} onChange={setFilters} hasRitual={hasRitual} hasPreparation={hasPreparation} />
        {slots.spellRowAvailable && <button type="button" className={`button button-secondary button-toggle${onlyCastable ? ' active' : ''}`}
          aria-pressed={onlyCastable} onClick={() => setOnlyCastable(value => !value)}>Pode conjurar</button>}
        {hasSlotControls && (
          <TooltipButton type="button" className={`button button-secondary button-toggle spellbook-casting-toggle${showSlotDrawer ? ' active' : ''}`}
            aria-expanded={showSlotDrawer}
            aria-label={showSlotDrawer ? 'Fechar espaços' : 'Espaços & Conjurar'}
            title={showSlotDrawer ? 'Fechar espaços' : 'Espaços & Conjurar'}
            onClick={() => { rowCasting.clear(); setShowCastPicker(false); setShowSlotDrawer(v => !v); setSelectedSpellId(undefined); }}>
            <i className={`fas fa-${showSlotDrawer ? 'times' : 'wand-sparkles'}`} aria-hidden="true" />
            <span>{showSlotDrawer ? 'Fechar espaços' : 'Espaços & Conjurar'}</span>
          </TooltipButton>
        )}
      </ItemsActionBar>
      <div className="tab-content">
        <SheetPins ctx={ctx} tab="spellbook" search={controls.search} onCast={spellId => { if (panelActive) { rowCasting.clear(); setShowCastPicker(false); setSelectedSpellId(spellId); setShowSlotDrawer(false); } }} />
        {panelActive && selectedSpellId !== undefined && hasSlotControls && slots.castSpellForm && <InlineSpellCasting key={selectedSpellId} theme={ctx.theme} spellName={ctx.sheetView.names[selectedSpellId] ?? selectedSpellId} onClose={() => setSelectedSpellId(undefined)}>
          {dialog => slots.castSpellForm?.({ ctx, spellId: selectedSpellId, ...dialog })}
        </InlineSpellCasting>}
        {panelActive && showSlotDrawer && hasSlotControls && (
          <>
            {(slots.concentrationControl || slots.spellSlotsControl) && (
              <div className="tidy5e-embedded-panel">
                {slots.concentrationControl?.({ ctx })}
                {slots.spellSlotsControl?.({ ctx })}
              </div>
            )}
            {slots.castSpellForm && (
              <button type="button" className="button button-primary" onClick={() => setShowCastPicker(true)}>
                <i className="fas fa-wand-sparkles" aria-hidden="true" /> Conjurar magia
              </button>
            )}
            {showCastPicker && slots.castSpellForm && <InlineSpellCasting theme={ctx.theme} onClose={() => setShowCastPicker(false)}>
              {dialog => slots.castSpellForm?.({ ctx, ...dialog })}
            </InlineSpellCasting>}
          </>
        )}
        {!sections.some(section => section.rows.length) && (sections.length === 0 || controls.search.trim() || hasSpellFilters(filters)) && (
          <div className="empty-state-container" style={{ padding: '1.5rem' }}>
            <span className="color-text-lighter font-default-medium">
              {hasAnyMagic ? 'Nenhuma magia encontrada.' : 'Este personagem ainda não possui conjuração ou magias concedidas.'}
            </span>
          </div>
        )}
        <PreparationTables ctx={ctx} controls={controls} sections={sections} castingRowKey={rowCasting.key} onCastRow={onCastRow} onCloseCastRow={rowCasting.clear} />

        {/* Port of ActorSpellbookFooter.svelte / SpellcastingClassSummaryCard.svelte.
            Show the pinned compact summary first; the class name toggles details. */}
        {classes.length > 0 && (
          <div className={`sheet-footer spellbook-footer flexrow${classes.length > 1 ? ' multiclass' : ''}`}>
            <div className={`sheet-footer-left spellcasting-cards flexcol${compactCastingCards ? ' compact' : ''}`}>
              {classes.map(sc => {
                const ability = ctx.abilities.find(entry => entry.key === sc.ability);
                const abilityName = ability?.label ?? ABILITY_LABEL[sc.ability].short.toUpperCase();
                const prepared = sc.preparedSpellIds?.length;
                const primary = sheet.classes[0]?.classId === sc.classId;
                const className = nameOf(sc.classId, names);
                const preparationLabel = prepared === undefined ? 'Limite de preparo' : 'Preparadas';
                return [false, true].map(compact => (
                  <div key={`${sc.classId}:${compact}`} className={`spellcasting-class-card${compact ? ' compact' : ''} flexrow${classes.length > 1 ? ' multiclass' : ''}${primary ? ' primary' : ''}`} data-ability={sc.ability}>
                    <div className="header flexshrink">
                      <TooltipButton type="button" className="unbutton name font-title-small" aria-expanded={!compactCastingCards}
                        title={compactCastingCards ? 'Expandir resumo de conjuração' : 'Recolher resumo de conjuração'}
                        onClick={() => setCompactCastingCards(value => !value)}>{className}</TooltipButton>
                      {primary && <i className="fa-solid fa-chess-queen primary-icon color-text-gold-emphasis"
                        role="img" aria-label="Classe inicial" title="Classe inicial" />}
                    </div>
                    <div className="info pills flex1">
                      {!compact && <div className="spellcasting-ability pill pill-medium hide-collapsed">{abilityName}</div>}
                      <TidyTooltip content={abilityName} renderTrigger={trigger => <div {...trigger} className={compact ? '' : 'pill pill-medium'} tabIndex={0}>
                        <span className={`label font-label-medium ${compact ? 'color-text-gold-emphasis' : 'color-text-lighter'}`}>{compact ? ABILITY_LABEL[sc.ability].short.toUpperCase() : 'Atributo'}</span>
                        {ability && <span className="value"><span className="sign font-label-medium color-text-lightest">{ability.mod.sign}</span><span className="font-data-medium">{ability.mod.value}</span></span>}
                      </div>} />
                      {compact && <div className="divider-dot hide-tiny" />}
                      <TooltipButton type="button" className={compact ? 'unbutton hide-tiny' : 'pill pill-medium interactive'}
                        title="Ver conta do ataque mágico" onClick={() => setDetail({ title: `Ataque mágico (${nameOf(sc.classId, names)})`, stat: sc.attack, signedTotal: true })}>
                        <span className="label font-label-medium color-text-lighter">Ataque</span><span className="value font-data-medium">{signed(sc.attack.total)}</span>
                      </TooltipButton>
                      {compact && <div className="divider-dot" />}
                      <TooltipButton type="button" className={compact ? 'unbutton' : 'pill pill-medium interactive'}
                        title="Ver conta da CD de magia" onClick={() => setDetail({ title: `CD de magia (${nameOf(sc.classId, names)})`, stat: sc.saveDc, signedTotal: false })}>
                        <span className="label font-label-medium color-text-lighter">CD</span><span className="value font-data-medium">{sc.saveDc.total}</span>
                      </TooltipButton>
                      <TidyTooltip content={preparationLabel} renderTrigger={trigger => <div {...trigger} tabIndex={0} className={`pill pill-medium hide-collapsed${compact ? ' spellbook-prep-count hide-tiny' : ''}`}>
                        {compact ? <i className="fa-solid fa-book" role="img" aria-label={preparationLabel} /> : <span className="label font-label-medium color-text-lighter">{preparationLabel}</span>}
                        <span className="value preparations">
                          {prepared !== undefined && <><span className="count font-data-medium">{prepared}</span><span className="separator font-default-medium color-text-gold">/</span></>}
                          <span className="max font-label-medium color-text-lighter">{sc.preparedSpells}</span>
                        </span>
                      </div>} />
                    </div>
                  </div>
                ));
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function characterSpellSections(ctx: TidyCharacterContext, controls: ItemTableControls, filter: SpellFilterQuery = 'all', sort: SpellSort = controls.sort === 'name' ? 'name' : 'level', byCircle = false, onlyCastable = false): SpellbookSection[] {
  const grouped = spellbookSections(ctx.sheet.spellcasting, ctx.sheetView.names, '', filter, sort, ctx.sheetView.spellDetails).flatMap(section => {
    if (byCircle || !section.key.startsWith('class:') || sort !== 'level') return [section];
    const groups = new Map<number | undefined, typeof section.rows>();
    for (const row of section.rows) {
      const rows = groups.get(row.level) ?? [];
      rows.push(row);
      groups.set(row.level, rows);
    }
    return [...groups].map(([level, rows]) => ({
      key: section.key + ':' + (level ?? 'unknown'),
      title: level === 0 ? 'Truques — ' + section.title : level === undefined ? 'Magias — ' + section.title : level + 'º Círculo — ' + section.title,
      rows,
    }));
  }).map(section => ({ ...section, key: 'spell:' + section.key, rows: section.rows.map(row=>({...row,sourceLabel:section.title,sourceKey:'spell:'+section.key})) }));
  const assigned = applyCustomSections(grouped, 'spell', controls.customSections.assignments, row => 'spell:' + row.id);
  const pools = byCircle ? spellSlotPools(ctx.sheet.spellcasting, ctx.character.spellSlotsSpent) : [];
  const slotSections = new Set(pools.map(spellSlotSectionKey));
  const sections = byCircle ? groupSpellbookByCircle(assigned, pools) : assigned;
  const visible = sections.map(section => ({
    ...section,
    rows: section.rows.filter(row => matchesItem(controls.search, row.name, row.sourceLabel ?? "", section.title) &&
      (!onlyCastable || (ctx.slots.spellRowAvailable?.(ctx, row) ?? true)))
      .sort((a, b) => (sort === 'level' ? (a.level ?? Infinity) - (b.level ?? Infinity) : 0) || a.name.localeCompare(b.name, 'pt-BR')),
  })).filter(section => section.rows.length || slotSections.has(section.key));
  return appendGlobalSections(visible, 'spell', controls.emptyGlobalSections, !onlyCastable && !hasSpellFilters(filter) && !controls.search.trim());

}
interface SpellTablesProps {
  ctx: TidyCharacterContext;
  controls: ItemTableControls;
  sections: SpellbookSection[];
  castingRowKey: string | undefined;
  onCastRow: (key: string) => void;
  onCloseCastRow: () => void;
}

interface PreparationControls {
  selected: ReadonlySet<string>;
  disabled: (id: string) => boolean;
  toggle: (id: string) => void;
}

type ClassPreparation = NonNullable<TidyCharacterContext['character']['druidPreparation']>;
function PreparationTables(props: SpellTablesProps) {
  const { ctx } = props;
  const wizard = ctx.sheet.spellcasting.classes.find(sc => sc.classId === 'wizard' && sc.preparedSpellIds !== undefined);
  const druid = ctx.sheet.spellcasting.classes.find(sc => sc.classId === 'druid' && sc.preparedSpellIds !== undefined);
  const wizardPrevious = ctx.character.wizardPreparation;
  const table = (preparations: Partial<Record<PreparationClass, PreparationControls>>) =>
    <div className="tidy-table-container"><SpellTables {...props} preparations={preparations} showSlotHeaders /></div>;
  const withDruid = (wizardControls?: PreparationControls) => {
    const wizardProps = wizardControls ? { wizard: wizardControls } : {};
    if (!ctx.canEdit || !druid) return table(wizardProps);
    return <ClassPreparationPanel ctx={ctx} classId="druid" caster={druid} previous={ctx.character.druidPreparation}>
      {controls => table({ ...wizardProps, druid: controls })}
    </ClassPreparationPanel>;
  };
  if (!ctx.canEdit || !wizard || !wizardPrevious) return withDruid();
  return <ClassPreparationPanel ctx={ctx} classId="wizard" caster={wizard} previous={wizardPrevious}>
    {withDruid}
  </ClassPreparationPanel>;
}

/** The Host accepts a versioned full selection, not immediate per-row edits. */
interface ClassPreparationProps {
  ctx: TidyCharacterContext;
  classId: PreparationClass;
  caster: TidyCharacterContext['sheet']['spellcasting']['classes'][number];
  previous: ClassPreparation | undefined;
  children: (controls: PreparationControls) => ReactNode;
}
export function ClassPreparationPanel(props: ClassPreparationProps) {
  const { ctx, caster, previous } = props;
  const allowed = ctx.view.state.combat === null && (!previous || previous.canChange || ctx.isGm);
  const key = JSON.stringify([ctx.character.id, previous?.revision, caster.spells, caster.preparedSpells, caster.preparedSpellIds, allowed]);
  return <ClassPreparationEditor key={key} {...props} allowed={allowed} />;
}
function ClassPreparationEditor({ ctx, classId, caster, previous, children, allowed }: ClassPreparationProps & { allowed: boolean }) {
  const initial = () => new Set((caster.preparedSpellIds ?? []).filter(id => caster.spells.includes(id)));
  const [selected, setSelected] = useState<ReadonlySet<string>>(initial);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const limit = wizardPreparationLimit(caster.spells, caster.preparedSpells);
  const selection = wizardPreparationSelection(caster.spells, caster.preparedSpells, selected);
  const preparation: PreparationControls = {
    selected,
    disabled: id => !allowed || busy || submitted || (!selected.has(id) && selected.size >= limit),
    toggle: id => {
      if (!allowed || busy || submitted) return;
      setSelected(current => toggleWizardPreparation(caster.spells, caster.preparedSpells, current, id));
    },
  };
  const label = classId === 'wizard' ? 'Preparação do Mago' : 'Preparação do Druida';
  const save = async () => {
    if (!allowed || busy || submitted || selection === undefined) return;
    setBusy(true);
    setError(null);
    try {
      const result = await ctx.adapter.dispatch({
        kind: classId === 'wizard' ? 'spell.prepare_wizard' : 'spell.prepare_druid',
        data: { characterId: ctx.character.id, expectedRevision: previous?.revision ?? 0, spellIds: selection },
      });
      if (result) setError(result); else setSubmitted(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally { setBusy(false); }
  };
  return <>
    <div className="items-action-bar flexrow" role="group" aria-label={label}>
      <span className="font-label-medium">{label} ({selected.size}/{limit})</span>
      {!allowed && <span className="color-text-lighter">{ctx.view.state.combat !== null ? 'Preparação indisponível em combate.' : 'Aguarde o próximo descanso longo.'}</span>}
      {allowed && <button type="button" className="button button-secondary" disabled={busy || submitted || selection === undefined} onClick={() => { void save(); }}>Salvar preparação</button>}
      {allowed && <button type="button" className="button button-secondary" disabled={busy || submitted} onClick={() => { setSelected(initial()); setError(null); }}>Cancelar alterações</button>}
      {error && <div role="alert">{error}</div>}
    </div>
    {children(preparation)}
  </>;
}

export function SpellTables({ ctx, controls, sections, castingRowKey, onCastRow, onCloseCastRow, preparations, showSlotHeaders = false }: SpellTablesProps & { preparations?: Partial<Record<PreparationClass, PreparationControls>>; showSlotHeaders?: boolean }) {
  const { sheetView, canEdit, slots } = ctx;
  const panelActive = useTabPanelActive();
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled] = useTidySetting('useContextMenu');
  const [sectionPicker, setSectionPicker] = useState<{ id: string; name: string; isAvailable: () => boolean } | null>(null);
  const pendingChat = useRef(new Set<string>());
  const pendingRemoval = useRef(new Set<string>());
  const [catalog, setCatalog] = useState<{ sectionKey: string; level: number; title: string; mode: 'browse' | 'grant' } | null>(null);
  const canBrowse = ctx.isGm && showSlotHeaders && panelActive && slots.spellbookCatalog !== undefined;
  const canGrant = canBrowse && controls.canConfigure && ctx.isGm && (slots.canGrantSpell?.(ctx) ?? false);
  const catalogVisible = canBrowse && catalog !== null && !controls.layout.sections.hidden.includes(catalog.sectionKey) && (catalog.mode === 'browse' || canGrant);
  if (catalog !== null && !catalogVisible) setCatalog(null);
  const closeCatalog = () => setCatalog(null);
  const casting = ctx.sheet.spellcasting;
  const latestMenu = useRef({ctx,controls,sections,preparations,panelActive,menusEnabled});
  latestMenu.current={ctx,controls,sections,preparations,panelActive,menusEnabled};
  if (sectionPicker && (!panelActive || !menusEnabled || !controls.canConfigure || !sectionPicker.isAvailable())) setSectionPicker(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [busySlots, setBusySlots] = useState<ReadonlySet<string>>(new Set());
  const [slotError, setSlotError] = useState<string | null>(null);
  const pendingSlots = useRef(new Set<string>());
  const orderedSections = controls.orderSections(sections);
  const slotHeaders = showSlotHeaders ? assignSpellSlotHeaders(
    spellSlotPools(casting, ctx.character.spellSlotsSpent), orderedSections, controls.layout.sections.hidden,
  ) : [];
  const standaloneSlots = slotHeaders.filter(header => header.sectionKey === undefined);
  const changeSlot = async (pool: SpellSlotPool, change: 'spend' | 'restore') => {
    const intent = spellSlotIntent(ctx.character.id, pool, change, canEdit && panelActive);
    if (!intent || pendingSlots.current.has(pool.key)) return;
    pendingSlots.current.add(pool.key);
    setBusySlots(previous => new Set([...previous, pool.key]));
    setSlotError(null);
    try {
      const result = await ctx.adapter.dispatch(intent);
      if (result) setSlotError(pool.label + ': ' + result);
    } catch (cause) {
      setSlotError(pool.label + ': ' + (cause instanceof Error ? cause.message : String(cause)));
    } finally {
      pendingSlots.current.delete(pool.key);
      setBusySlots(previous => { const next = new Set(previous); next.delete(pool.key); return next; });
    }
  };
  const tracker = (pool: SpellSlotPool) => <div className="flexrow flexshrink">
    <SpellSlotTracker pool={pool} canEdit={canEdit && panelActive} busy={busySlots.has(pool.key)} onChange={change => { void changeSlot(pool, change); }} />
    <FavoriteAction active={ctx.favorites.has('slot:' + pool.key)} toggle={() => ctx.toggleFavorite('slot:' + pool.key)} />
  </div>;
  const preparationFor = (section: SpellbookSection, row: SpellbookSection['rows'][number], current = preparations) => {
    const classId = spellPreparationClass(section.key, row);
    return classId && current?.[classId];
  };
  const rowKeys = controls.actionKeys('spell', resolveRowActions(SPELL_ROW_ACTIONS, { menu: menusEnabled && panelActive }));
  return <>
    {sectionPicker && <SectionAssignmentPicker controls={controls} id={sectionPicker.id} name={sectionPicker.name}
      initialTheme={ctx.theme} isAvailable={sectionPicker.isAvailable} onClose={() => setSectionPicker(null)} />}
    {slotError && <div role="alert">{slotError}</div>}
    {catalogVisible && catalog && slots.spellbookCatalog && typeof document !== 'undefined' && createPortal(
      <DocumentSheetDialog title={catalog.mode === 'grant' ? 'Adicionar magia' : 'Compêndio de magias'}
        subtitle={catalog.title} initialTheme={ctx.theme} dialogClass="tidy-spell-catalog-dialog"
        iconClass={catalog.mode === 'grant' ? 'fa-solid fa-plus' : 'fa-solid fa-magnifying-glass'} onClose={closeCatalog}>
        {slots.spellbookCatalog({ ctx, level: catalog.level, mode: catalog.mode, onDone: closeCatalog })}
      </DocumentSheetDialog>, document.body)}

    {standaloneSlots.length > 0 && <div className="spell-slot-strip" role="group" aria-label="Espaços de magia">
      <span className="font-label-medium color-text-lighter">Espaços de magia</span>
      {standaloneSlots.map(({ pool }) =>
        <div key={pool.key} className="spell-slot-chip" data-tidy-sheet-part="spell-slot-pool" data-slot-pool={pool.key}>
          <span className="font-label-medium color-text-gold">{pool.slot === 'pact' ? 'Pacto · ' : ''}{pool.level}º</span>
          {tracker(pool)}
        </div>
      )}
    </div>}
    {orderedSections.map(section => {
      const getCurrentRow = (spell: SpellbookSection['rows'][number]) => {
        const now=latestMenu.current;
        if(!now.panelActive || now.ctx.character.id!==ctx.character.id || now.controls.layout.sections.hidden.includes(section.key) || now.controls.collapsed.has(section.key))return undefined;
        const key = spellCastRowKey(section.key, spell);
        const matches=now.sections.flatMap(group=>group.key===section.key?group.rows.filter(row=>spellCastRowKey(group.key,row)===key):[]);
        return matches.length===1 && JSON.stringify(matches[0])===JSON.stringify(spell)?now:undefined;
      };
      const extensions = new Map<SpellbookSection['rows'][number], RowExtensionItems>();
      if (panelActive && !controls.collapsed.has(section.key) && !controls.layout.sections.hidden.includes(section.key) && ctx.api.getRegisteredRowCommands().length) {
        for (const spell of section.rows) {
          const makeContext = (current: TidyCharacterContext, tab: string) =>
            characterRowCommandContext(current.character.id, current.canEdit, tab, section.key, 'spell', spell.id, spellCastRowKey(section.key, spell), spell.name);
          const initial = makeContext(ctx, controls.tab);
          if (initial) extensions.set(spell, buildRowExtensionItems({ api: ctx.api, context: initial }, placement => {
            const now = getCurrentRow(spell);
            if (!now || (placement === 'menu' && !now.menusEnabled)) return;
            const context = makeContext(now.ctx, now.controls.tab);
            return context ? { api: now.ctx.api, context, onError: now.ctx.setErrorBanner } : undefined;
          }));
        }
      }
      const level = canBrowse ? spellbookCircleLevel(section.key) : undefined;
      const headerActions = level !== undefined ? <>
        <TooltipButton type="button" className="tidy-table-button button button-borderless button-icon-only"
          aria-label={`Buscar no compêndio: ${section.title}`} title="Buscar no compêndio"
          onClick={() => setCatalog({ sectionKey: section.key, level, title: section.title, mode: 'browse' })}>
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
        </TooltipButton>
        {canGrant && <TooltipButton type="button" className="tidy-table-button button button-borderless button-icon-only"
          aria-label={`Adicionar magia: ${section.title}`} title="Adicionar magia do compêndio"
          onClick={() => setCatalog({ sectionKey: section.key, level, title: section.title, mode: 'grant' })}>
          <i className="fa-solid fa-plus" aria-hidden="true" />
        </TooltipButton>}
      </> : undefined;
      const actionWidth = getRowActionWidthRems(section.rows, spell => [...rowKeys, ...(extensions.get(spell)?.inline.map(item => item.id) ?? [])],
        level === undefined ? [] : canGrant ? ['browse', 'add'] : ['browse']);
      const slotHeader = slotHeaders.find(header => header.sectionKey === section.key);
      return <TidyItemTable key={section.key} sectionKey={section.key} title={section.title} rows={section.rows} headerEnd={slotHeader && tracker(slotHeader.pool)} headerActions={headerActions}
    className={`spell-section${section.key.startsWith('spell:grant:') ? ' granted-spells' : ''}`} columns={SPELL_COLUMNS} controls={controls} actionWidthRems={actionWidth} minPrimaryRems={14}
    renderRow={(spell, visible) => {
      const rowExtensions = extensions.get(spell) ?? emptyRowExtensionItems;
      const key = spellCastRowKey(section.key, spell);
      const open = expanded.has(key);
      const metadata = sheetView.spellDetails?.[spell.id];
      const description = spellDescription(sheetView.details, spell.id);
      const presentation = spellPreparationPresentation(spell);
      const preparation = preparationFor(section, spell);
      const context = [spell.sourceLabel ?? section.title, spell.ritual ? 'Ritual' : '', spell.concentration ? 'Concentração' : '', spell.alwaysPrepared ? 'Sempre preparada' : spell.prepared === true ? 'Preparada' : spell.prepared === false ? 'Não preparada' : ''].filter(Boolean).join(' · ');
      const toggle = () => setExpanded(previous => { const next = new Set(previous); if (next.has(key)) next.delete(key); else next.add(key); return next; });
      const cast = panelActive && canCastSpellRow(spell, canEdit, Boolean(slots.castSpellForm), casting.canCast) ? () => onCastRow(key) : undefined;
      const castOpen = !!cast && castingRowKey === key;
      const castForm = slots.castSpellForm;
      const currentRow = () => getCurrentRow(spell);
      const togglePreparation = () => {
        const now=currentRow();
        const currentPreparation = now && preparationFor(section, spell, now.preparations);
        if(!now?.ctx.canEdit || !currentPreparation || !preparation || currentPreparation.disabled(spell.id) || currentPreparation.selected.has(spell.id)!==preparation.selected.has(spell.id))return;
        currentPreparation.toggle(spell.id);
      };
      const inspect = () => {
        const now = currentRow();
        if (now) now.ctx.openItemReference?.(spellItemReference(now.ctx, spell, section.title));
      };
      const shareInChat = async () => {
        const now = currentRow();
        if (!now?.ctx.canEdit || !now.menusEnabled || pendingChat.current.has(spell.id)) return;
        pendingChat.current.add(spell.id);
        try {
          const message = spellChatMessage(spell, now.ctx.sheetView.spellDetails?.[spell.id], spellDescription(now.ctx.sheetView.details, spell.id));
          const result = await now.ctx.adapter.dispatch({ kind: 'chat.message', data: { text: message } });
          if (result && latestMenu.current.ctx.character.id === now.ctx.character.id) latestMenu.current.ctx.setErrorBanner(result);
        } catch (error) {
          if (latestMenu.current.ctx.character.id === now.ctx.character.id) latestMenu.current.ctx.setErrorBanner(error instanceof Error ? error.message : String(error));
        } finally {
          pendingChat.current.delete(spell.id);
        }
      };
      const grantId = showSlotHeaders && controls.canConfigure && ctx.isGm ? slots.removableSpellGrant?.(ctx, spell) : undefined;
      const removeGrant = async () => {
        if (!grantId || pendingRemoval.current.has(grantId)) return;
        const valid = () => {
          const now = currentRow();
          return now?.ctx.isGm && now.controls.canConfigure && now.menusEnabled &&
            now.ctx.slots.removableSpellGrant?.(now.ctx, spell) === grantId ? now : undefined;
        };
        if (!valid()) return;
        pendingRemoval.current.add(grantId);
        try {
          if (!(await confirmAction({ title: 'Remover a concessão de ' + spell.name + '?', action: 'Remover magia', danger: true }))) return;
          const now = valid();
          if (!now) return;
          const error = await now.ctx.adapter.dispatch({ kind: 'adjustment.remove', data: { characterId: now.ctx.character.id, adjustmentId: grantId } });
          if (error && latestMenu.current.ctx.character.id === now.ctx.character.id) latestMenu.current.ctx.setErrorBanner(error);
        } catch (error) {
          if (latestMenu.current.ctx.character.id === ctx.character.id) latestMenu.current.ctx.setErrorBanner(error instanceof Error ? error.message : String(error));
        } finally { pendingRemoval.current.delete(grantId); }
      };
      const showRowMenu = menusEnabled && panelActive ? (event: Parameters<typeof openMenu>[0]) => {
        if (!currentRow()) return;
        openMenu(event, [...buildItemContextMenu({
          canEdit: canEdit && panelActive,
          onUse: cast ? () => { const now=currentRow(); if(now && canCastSpellRow(spell,now.ctx.canEdit,!!now.ctx.slots.castSpellForm,now.ctx.sheet.spellcasting.canCast))cast(); } : undefined,
          useLabel: 'Opções de conjuração',
          useIcon: 'fa-solid fa-wand-sparkles',
          onInspect: ctx.openItemReference ? inspect : undefined,
          onDisplayInChat: canEdit ? () => { void shareInChat(); } : undefined,
          onChooseSection: controls.canConfigure ? () => {
            const isAvailable = () => {
              const now = currentRow();
              return now?.controls.canConfigure === true && now.menusEnabled;
            };
            if (isAvailable()) setSectionPicker({ id: 'spell:' + spell.id, name: spell.name, isAvailable });
          } : undefined,
          onDelete: grantId ? () => { void removeGrant(); } : undefined,
          deleteLabel: 'Remover magia',
          prepared: preparation?.selected.has(spell.id),
          onTogglePrepare: preparation && !preparation.disabled(spell.id) ? togglePreparation : undefined,
          isFavorite: ctx.favorites.has('spell:' + spell.id), onToggleFavorite: () => { const now=currentRow(); const id='spell:'+spell.id; if(now && now.ctx.favorites.has(id)===ctx.favorites.has(id))now.ctx.toggleFavorite(id); },
        }), ...rowExtensions.menu], ctx.theme);
      } : undefined;
      return <TidyItemRow key={key} id={spell.id} kind="spell" className={"spellbook-entry " + presentation.className} name={spell.name} icon="spell" image={metadata?.image ?? undefined}
        subtitle={context} expanded={open} onExpand={toggle} onUse={cast} useLabel={`Opções de conjuração: ${spell.name}`}
        useIcon="fa-solid fa-wand-sparkles" useExpanded={castOpen} columns={visible} actionWidthRems={actionWidth}
        onContextMenu={showRowMenu}
        cell={column => {
          const key = SPELL_COLUMNS.find(item => item.key === column)?.key;
          if (!key) return null;
          const value = key === 'roll' ? (metadata?.roll ?? spellRowRoll(ctx, spell) ?? '—') : (metadata?.[key] ?? '—');
          return <SpellCellValue column={key} value={value} concentration={spell.concentration} ritual={spell.ritual} materials={metadata?.materials} />;
        }}
        summary={<>
          {metadata?.castingTime && !description?.includes(metadata.castingTime) && <div className="font-label-medium">Tempo: {metadata.castingTime}</div>}
          <SpellMaterialSupplies rows={metadata?.materialSupplies ?? []} problem={metadata?.materialProblem} />
          {description ?? 'Descrição não disponibilizada pelo Host.'}
        </>}
        afterRow={castOpen && castForm ? <InlineSpellCasting key={key} theme={ctx.theme} spellName={spell.name} onClose={onCloseCastRow}>
          {dialog => castForm({ ctx, spellId: spell.id, sourceKey: spell.sourceKey ?? section.key, ...dialog })}
        </InlineSpellCasting> : undefined}
        actions={<><RowActionsColumn keys={rowKeys} renderers={{
          prepare: () => preparation ? <TooltipButton type="button" className="tidy-table-button button button-borderless button-icon-only"
            aria-label={`Preparar magia: ${spell.name}`} aria-pressed={preparation.selected.has(spell.id)}
            title={preparation.selected.has(spell.id) ? 'Preparada (seleção)' : 'Não preparada (seleção)'}
            disabled={!panelActive || preparation.disabled(spell.id)} onClick={() => { if (panelActive) preparation.toggle(spell.id); }}>
            <i aria-hidden="true" className={`spell-row-icon method-spell can-prepare fa-solid ${preparation.selected.has(spell.id) ? 'fa-book prepared' : 'fa-book-open unprepared'}`} />
          </TooltipButton> : <TidyTooltip content={presentation.label} renderTrigger={trigger => <span {...trigger} className="spellbook-preparation-marker" role="img" tabIndex={0} aria-label={presentation.label}>
            <i className={'spell-row-icon fa-solid ' + presentation.icon} aria-hidden="true" />
          </span>} />,
          section: () => <SectionAssignmentAction controls={controls} id={'spell:'+spell.id} name={spell.name} />,
          favorite: () => <FavoriteAction active={ctx.favorites.has('spell:' + spell.id)} toggle={() => ctx.toggleFavorite('spell:' + spell.id)} />,
          menu: () => showRowMenu && <TidyMenuButton tooltip className="tidy-table-button button button-borderless button-icon-only"
            aria-label={`Menu da magia: ${spell.name}`} title="Menu da magia" onClick={showRowMenu}>
            <i className="fa-solid fa-ellipsis-vertical" aria-hidden="true" />
          </TidyMenuButton>,
        }} /><RowExtensionActions actions={rowExtensions.inline} /></>} />;
    }} />; })}</>;
}
