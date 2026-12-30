import { formatLength, formatLengthRange, useMeasurements } from '../../../store/measurements';
import { MASTERY_SUMMARIES } from '../../../../../shared/reference-summaries';
import { TooltipButton } from '../tooltips/TooltipButton';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildSkillRollContextMenu } from '../context-menu/builders';
import { useTabPanelAttributes, useTabPanelActive } from '../components/TidyPersistentTab';
import { applyCustomSections } from '../features/custom-item-sections';
import { SectionAssignmentAction } from '../components/SectionAssignmentAction';
import { RowActionsColumn } from '../components/RowActionsColumn';
import { resolveRowActions, getRowActionWidthRems, ATTACK_ROW_ACTIONS } from '../features/row-actions';
import { AttackDamageCell, attackDamageParts } from '../components/CombatRowPresentation';
import { SheetPins } from '../components/SheetPins';
import { Fragment, useRef, useState } from 'react';
import { ActionSpellOrganization, useActionSpellGrouping } from '../components/ActionSpellOrganization';
import { useInlineSpellCasting } from '../features/use-inline-spell-casting';
import { InlineSpellCasting } from '../components/InlineSpellCasting';
import { currentHitPoints, humanizeId, signed } from '../labels';
import { FavoriteAction, ItemsActionBar, TidyItemRow, TidyItemTable, matchesItem, sortItems, useItemTableControls, type ItemColumn, type ItemTableControls } from '../components/TidyItemTable';
import { FeatureTables, featureSections } from './FeaturesTab';
import { InventoryTables, inventorySections, useInventoryInspector } from './InventoryTab';
import { SpellTables, characterSpellSections } from './SpellbookTab';
import type { TidyCharacterContext } from '../types';
import { useTidySetting } from '../settings/store';
import { characterInCombat } from '../features/death-saves';
import { actionInventory, actionSpellSections } from '../features/action-list';

const ATTACK_COLUMNS: readonly ItemColumn[] = [
  { key: 'roll', label: 'Acerto', widthRems: 3.125, priority: 3 },
  { key: 'formula', label: 'Dano', widthRems: 5, priority: 2 },
  { key: 'range', label: 'Alcance', widthRems: 5, priority: 1 },
];
type Attack = TidyCharacterContext['sheet']['attacks'][number];
function attackSections(ctx:TidyCharacterContext,controls:ItemTableControls) {
  return applyCustomSections([{key:'attacks',title:'Ataques',rows:[...ctx.sheet.attacks]}],'attack',controls.customSections.assignments,row=>'attack:'+row.instanceId).map(section=>({...section,rows:sortItems(section.rows.filter(row=>matchesItem(controls.search,row.name,section.title)),controls.sort,row=>row.name)})).filter(section=>section.rows.length);
}
function AttackTable({ ctx, controls, section }: { ctx: TidyCharacterContext; controls: ItemTableControls; section: ReturnType<typeof attackSections>[number] }) {
  const { roller, setDetail, sheet, canEdit } = ctx;
  const { openMenu } = useTidyContextMenu();
  const [menusEnabled] = useTidySetting('useContextMenu');
  const { length: lengthUnit } = useMeasurements();
  const [masteryReferences] = useTidySetting('referenceTooltipMastery');
  const canRoll = canEdit && roller !== undefined;
  const { rows } = section;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const rowKeys = controls.actionKeys('attack', resolveRowActions(ATTACK_ROW_ACTIONS, canRoll));
  const actionWidth = getRowActionWidthRems(rows, () => rowKeys);
  const attackAction = sheet.attackAction;
  return <TidyItemTable sectionKey={section.key} title={<>{section.title}{section.key === 'attacks' && attackAction && attackAction.attacks > 1 ? ' · ' + attackAction.attacks + ' por ação' : ''}</>}
    rows={rows} columns={ATTACK_COLUMNS} controls={controls} actionWidthRems={actionWidth} renderRow={(a, visible) => {
      const damage = attackDamageParts(a);
      const hasDamageDice = [...damage.map(part => part.formula), a.versatileDice ?? ''].some(formula => /[1-9]\d*d(?:\d+|[abeg-z])/u.test(formula));
      const reach = a.range ? formatLengthRange(a.range.normal, a.range.long, lengthUnit) : formatLength(a.reach, lengthUnit);
      const favKey = 'attack:' + a.instanceId;
      const mastery = a.mastery?.available ? 'Maestria: ' + humanizeId(a.mastery.property) : undefined;
      const masterySummary = a.mastery?.available && a.mastery.property in MASTERY_SUMMARIES
        ? MASTERY_SUMMARIES[a.mastery.property as keyof typeof MASTERY_SUMMARIES]
        : undefined;
      const masteryTooltip = mastery && masterySummary && masteryReferences ? (
        <div className="tidy-reference-tooltip">
          <strong>{mastery}</strong>
          <p>{masterySummary}</p>
        </div>
      ) : null;
      const context = [!a.proficient ? 'Sem proficiência' : '', a.pact ? 'Arma do pacto' : '', a.versatileDice ? 'Versátil (' + a.versatileDice + ')' : ''].filter(Boolean).join(' · ');
      const open = expanded.has(a.instanceId);
      const toggle = (forceOpen = false) => setExpanded(previous => {
        const next = new Set(previous);
        if (!forceOpen && next.has(a.instanceId)) next.delete(a.instanceId);
        else next.add(a.instanceId);
        return next;
      });
      const inspectAttack = () => setDetail({ title: 'Ataque: ' + a.name, stat: a.attack, signedTotal: true });
      const inspectDamage = () => setDetail({ title: 'Dano: ' + a.name, stat: a.damage.bonus, signedTotal: true });
      const rollAttack = canRoll ? () => roller?.attack(a) : undefined;
      const manualAttack = canRoll && roller?.attackManual ? () => roller.attackManual?.(a) : undefined;
      return <TidyItemRow key={a.instanceId} id={a.instanceId} kind="weapon" name={a.name} icon="weapon"
        image={ctx.sheetView.inventoryDetails?.[a.instanceId]?.image ?? undefined} subtitle={context}
        onUse={rollAttack} useLabel={'Rolar ataque: ' + a.name} expanded={open} onExpand={() => toggle()}
        onContextMenu={menusEnabled && manualAttack && rollAttack ? event => {
          openMenu(event, buildSkillRollContextMenu({ label: a.name, canRoll, onRollNormal: rollAttack, onRollManual: manualAttack, onInspect: inspectAttack }), ctx.theme);
        } : undefined}
        state={mastery && (masteryTooltip ? (
          <TidyTooltip content={masteryTooltip} theme={ctx.theme} focusable>
            <i className="fa-solid fa-circle-star color-icon-theme-highlight highlighted mastery item-state-indicator"
              aria-label={mastery} role="img" />
          </TidyTooltip>
        ) : (
          <i className="fa-solid fa-circle-star color-icon-theme-highlight highlighted mastery item-state-indicator"
            title={mastery} aria-label={mastery} role="img" />
        ))}
        summary={<>
          <TooltipButton type="button" className="button button-borderless" title="Ver conta do ataque" onClick={inspectAttack}>Acerto {signed(a.attack.total)}</TooltipButton>
          {manualAttack && <TooltipButton type="button" className="button button-borderless" onClick={manualAttack}>Arremessar ataque na bandeja 3D</TooltipButton>}
          <TooltipButton type="button" className="button button-borderless" title="Ver conta do dano" onClick={inspectDamage}>Bônus de dano</TooltipButton>
          {canRoll && hasDamageDice && roller?.damageManual && <>
            <TooltipButton type="button" className="button button-borderless" onClick={() => roller.damageManual?.(a.instanceId, false, a.name)}>Arremessar dano na bandeja 3D</TooltipButton>
            <TooltipButton type="button" className="button button-borderless" onClick={() => roller.damageManual?.(a.instanceId, true, a.name)}>Arremessar dano crítico na bandeja 3D</TooltipButton>
          </>}
          <span> · Alcance {reach}</span>
          <ul>{damage.map(({ formula, type }, index) => <li key={index}>{formula} {type}</li>)}</ul>
        </>}
        columns={visible} actionWidthRems={actionWidth}
        cell={key => key === 'roll' ? <TooltipButton type="button" className="button button-borderless" title="Ver conta do ataque" onClick={inspectAttack}>{signed(a.attack.total)}</TooltipButton> :
          key === 'formula' ? <AttackDamageCell parts={damage} onInspect={inspectDamage} onExpand={() => toggle(true)} /> : reach}
        actions={<RowActionsColumn keys={rowKeys} renderers={{
          section: () => <SectionAssignmentAction controls={controls} id={favKey} name={a.name} />,
          favorite: () => <FavoriteAction active={ctx.favorites.has(favKey)} toggle={() => ctx.toggleFavorite(favKey)} />,
          attack: () => <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Rolar ataque: ' + a.name} title="Rolar ataque" onClick={rollAttack}><i className="fas fa-dice-d20" /></TooltipButton>,
          damage: () => <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Rolar dano" onClick={() => roller?.damage(a.instanceId, false)}><i className="fas fa-dice" /></TooltipButton>,
          critical: () => <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Rolar dano crítico" onClick={() => { if (roller) roller.damage(a.instanceId, true); }}><i className="fas fa-burst" /></TooltipButton>,
        }} />} />;
    }} />;
}

/** Like CharacterSheetTab.svelte, dispatch to the existing inventory, feature
 * and spell tables. Only spells have a common timing projection in this Host. */
export function ActionsTab({ ctx }: { ctx: TidyCharacterContext }) {
  const panel = useTabPanelAttributes('actions');
  const panelActive = useTabPanelActive();
  const { character, sheet, view, canEdit, slots } = ctx;
  const controls = useItemTableControls(ctx.character.id, 'actions', 'character', ctx.canEdit && ctx.unlocked);
  const [includeConsumables] = useTidySetting('actionListIncludeConsumables');
  const [limitToCantrips] = useTidySetting('actionListLimitActionsToCantrips');
  const [includeLongCasting]=useTidySetting('actionListIncludeMinuteLongSpellsAsActions');
  const [includeUsable]=useTidySetting('characterSheetTabAutomaticallyIncludeUsableItems');
  const items = actionInventory(sheet.inventory, ctx.sheetView.inventoryDetails, includeConsumables,includeUsable);
  const [grouping, setGrouping] = useActionSpellGrouping(character.id);
  const tabContent = useRef<HTMLDivElement>(null);
  const sourceSpells = characterSpellSections(ctx, {...controls, search: ''});
  const spellSections = (search: string) => actionSpellSections(sourceSpells, ctx.sheetView.spellDetails,
    { limitToCantrips, hasCastableList: sheet.spellcasting.castable !== undefined, search, includeLongCasting, grouping });
  const allSpellSections = spellSections('');
  const [filter, setFilter] = useState<'all' | 'attacks' | 'inventory' | 'spells' | 'features'>('all');
  const [selectedSpellId, setSelectedSpellId] = useState<string | undefined>();
  if ((!panelActive || !canEdit || !slots.castSpellForm) && selectedSpellId !== undefined) setSelectedSpellId(undefined);
  const inCombat = characterInCombat(view.state, character.id);
  const targets = Object.values(view.state.tokens).filter(t => t.mapId === view.state.activeMapId && t.characterId !== character.id).map(t => ({ id: t.id, name: t.name }));
  const currentHp = currentHitPoints(sheet.hpMax.total, character.hp);
  const hasResourceSlots = slots.hitDiceControl !== undefined || slots.resourcesControl !== undefined || slots.heldInspiration !== undefined;
  const attacks = filter === 'all' || filter === 'attacks' ? attackSections(ctx,controls) : [];
  const inventory = filter === 'all' || filter === 'inventory' ? inventorySections(ctx, controls, items) : [];
  const inspector=useInventoryInspector(ctx,controls,inventory);
  const showSpells = filter === 'all' || filter === 'spells';
  const spells = !showSpells ? [] : controls.search.trim() ? spellSections(controls.search) : allSpellSections;
  const rowCasting = useInlineSpellCasting(ctx, controls, spells);
  const onCastRow = (key: string) => {
    setSelectedSpellId(undefined);
    rowCasting.toggle(key);
  };
  const features = filter === 'all' || filter === 'features' ? featureSections(ctx, controls) : [];
  const keys = [...attacks.map(section=>section.key), ...inventory.map(s => s.key), ...spells.map(s => s.key), ...features.map(s => s.key)];
  const filters = [
    { key: 'attacks', label: 'Ataques', short: 'Atq.' },
    { key: 'inventory', label: 'Itens', short: 'Itens' },
    { key: 'spells', label: 'Magias', short: 'Mag.' },
    { key: 'features', label: 'Características', short: 'Caract.' },
  ] as const;
  return <div {...panel}>
    <ItemsActionBar controls={controls} sectionKeys={keys} configSections={[
      ...attackSections(ctx,{...controls,search:''}).map(section=>({key:section.key,label:section.title})),
      ...inventorySections(ctx, {...controls,search:''}, items).map(section => ({key:section.key,label:section.title})),
      ...allSpellSections.map(section => ({key:section.key,label:section.title})),
      ...featureSections(ctx, {...controls,search:''}).map(section => ({key:section.key,label:section.title})),
    ]} placeholder="Filtrar ataques e ações…">
      <div className="button-group" role="group" aria-label="Filtrar ações">
        {filters.map(({key,label,short}) => <TooltipButton key={key} type="button" className={`button button-secondary button-toggle${filter === key ? ' active' : ''}`}
          aria-label={label} title={label} data-filter-text={label} data-filter-abbr={short}
          aria-pressed={filter === key} onClick={() => setFilter(value => value === key ? 'all' : key)}>{label}</TooltipButton>)}
      </div>
    </ItemsActionBar>
    <div className="tab-content" ref={tabContent}>
      {canEdit && slots.rollToolbar && (
        <div className="tidy5e-roll-toolbar-bar tidy5e-embedded-panel" role="group" aria-label="Opções da próxima rolagem">
          {slots.rollToolbar({ ctx, targets })}
        </div>
      )}
        <SheetPins ctx={ctx} tab="actions" search={controls.search} onCast={spellId => { if (panelActive) { rowCasting.clear(); setSelectedSpellId(spellId); } }} />
      {panelActive && selectedSpellId !== undefined && canEdit && slots.castSpellForm && <InlineSpellCasting key={selectedSpellId} theme={ctx.theme} spellName={ctx.sheetView.names[selectedSpellId] ?? selectedSpellId} onClose={() => setSelectedSpellId(undefined)}>
        {dialog => slots.castSpellForm?.({ ctx, spellId: selectedSpellId, ...dialog })}
      </InlineSpellCasting>}
      <div className="tidy-table-container">
        {keys.length === 0 && <div className="empty-state-container empty-state-description">Nenhuma ação encontrada.</div>}
        {controls.orderSections([
          ...attacks.map(section=>({key:section.key,content:<AttackTable ctx={ctx} controls={controls} section={section} />})),
          ...inventory.map(section => ({key:section.key,content:<InventoryTables ctx={ctx} controls={controls} sections={[section]} showActivityUses onInspect={inspector.inspect} />})),
          ...spells.map(section => ({key:section.key,content:<SpellTables ctx={ctx} controls={controls} sections={[section]} castingRowKey={rowCasting.key} onCastRow={onCastRow} onCloseCastRow={rowCasting.clear} />})),
          ...features.map(section => ({key:section.key,content:<FeatureTables ctx={ctx} controls={controls} sections={[section]} />})),
        ]).map(section => <Fragment key={section.key}>{section.content}</Fragment>)}
        {inspector.sheet}
        {controls.canConfigure && showSpells && allSpellSections.length > 0 && <ActionSpellOrganization grouping={grouping} onChange={next => {
          rowCasting.clear();
          setGrouping(() => next);
          if (tabContent.current) tabContent.current.scrollTop = 0;
        }} />}
          {/* Death Saves Panel (when at 0 HP or active) */}
          {slots.deathSavesPanel?.({ ctx, currentHp, inCombat })}

          {/* Resources, Feature Uses, Hit Dice, Held Inspiration */}
          {hasResourceSlots && (
            <div className="tidy5e-embedded-panel">
              <h4 className="font-title-small color-text-gold" style={{ marginBottom: '0.4rem' }}>
                Recursos &amp; Dados de Vida
              </h4>
              {slots.hitDiceControl && (
                <div style={{ marginBottom: '0.5rem' }}>
                  {slots.hitDiceControl({ ctx })}
                </div>
              )}
              {slots.resourcesControl?.({ ctx })}
              {slots.heldInspiration?.({ ctx })}
            </div>
          )}

          {canEdit && slots.featureUses && (
            <div className="tidy5e-embedded-panel">
              {slots.featureUses({ ctx })}
            </div>
          )}

          {canEdit && view.state.activeMapId !== null && slots.saveEffectForm && (
            <div className="tidy5e-embedded-panel">
              {slots.saveEffectForm({ ctx, targets })}
            </div>
          )}
      </div>
    </div>
  </div>;
}
