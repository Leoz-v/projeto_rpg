/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeSidebarTabs } from './settings/sidebar-preferences';
const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
describe('native Quadrone layout cascade', () => {
  it('keeps flex utilities less specific than native components', () => {
    const css = source('../css/foundry-bridge.css');
    expect(css).toContain('.tidy5e-sheet :where(.flexrow)');
    expect(css).toContain('.tidy5e-sheet :where(.flexcol)');
  });
  it('keeps concentration below initiative without an overlapping roll target', () => {
    const css = source('../css/foundry-bridge.css');
    expect(css).toContain('.ability.initiative .concentration {\n  position: static;');
    expect(source('./TidyHeader.tsx')).toContain('className="concentration flexcol aux-config"');
  });
  it('retains filter, sort and cast controls in the native button-group presentation', () => {
    const spellbook = source('./tabs/SpellbookTab.tsx');
    expect(spellbook).toContain("<SpellbookFilters filters={filters}");
    expect(source("./components/SpellbookFilters.tsx")).toContain("button-group flexrow spellbook-filters");
    expect(source('./components/TidyItemTable.tsx')).toContain("controls.setSort(value => value === 'name' ? 'original' : 'name')");
    expect(spellbook).toContain('setSelectedSpellId(spellId)');
  });
});

describe('upstream character header structure', () => {
  const header = source('./TidyHeader.tsx');
  it('inherits the sheet theme and retains the native copy-name control', () => {
    expect(header).toContain('className="sheet-header flexcol"');
    expect(header).toContain('className="cursor highlight-on-hover"');
    expect(header).toContain('navigator.clipboard.writeText(character.name)');
  });
  it('wires the native subtitle to the resolved Basic Theme setting', () => {
    expect(header).toContain('<CharacterSubtitle');
    expect(header).toContain('basicTheme={basicTheme}');
    expect(source('./TidyCharacterSheet.tsx')).toContain('basicTheme={themeSettings.useBasicTheme}');
    expect(header).not.toContain('ctx.backgroundName');
  });
  it('selects stacked inspiration styling when a held die is present', () => {
    expect(header).toContain("hasHeldInspiration ? 'stacked' : 'single'");
    expect(header.match(/hasHeldInspiration \? 'stacked' : 'single'/g)).toHaveLength(2);
  });
  it('leaves title and name-row alignment to the native header CSS', () => {
    const css = source('../css/foundry-bridge.css');
    expect(css).not.toContain('.sheet-header h1.actor-name > span');
    expect(css).not.toContain('.sheet-header .actor-details-name-row {');
  });
});

describe('native character tab strip and vitals', () => {
  const header = source('./TidyHeader.tsx');
  const tabs = source('./components/TidyTabs.tsx');
  it('shares one tab strip for built-in and extension tabs with native styling', () => {
    expect(header).toContain('...customTabs]');
    expect(header).toContain('<TidyTabs');
    expect(tabs).toContain('data-tab-id={tab.id}');
    expect(tabs).toContain("'first-tab'");
    expect(tabs).toContain("'no-border-on-last-tab'");
    expect(tabs).toContain("'icon-start'");
    expect(tabs).toContain('tab-icon');
  });
  it('uses roving focus and wraparound arrow-key navigation', () => {
    expect(tabs).toContain('tabIndex={active ? 0 : -1}');
    expect(tabs).toContain("e.key === 'ArrowRight' || e.key === 'ArrowDown'");
    expect(tabs).toContain("e.key === 'ArrowLeft' || e.key === 'ArrowUp'");
    expect(tabs).toContain('(index + delta + tabs.length) % tabs.length');
    expect(tabs).toContain('selectedTab !== selectedTabId) onTabSelected(selectedTab)');
    expect(tabs).toContain('if (!nextTab) return');
  });
  it('only adds extra tabs via Ctrl-click when enabled by the character sheet', () => {
    const sheet = source('./TidyCharacterSheet.tsx');
    expect(tabs).toContain('event.ctrlKey && onExtraTab && selectedTab !== tab.id');
    expect(sheet).toContain("useTidySetting('truesight')");
    expect(sheet).toContain('onExtraTab={truesight ? addExtraTab : undefined}');
    expect(sheet).toContain('setExtraTabs(new Set())');
    expect(sheet).toContain('customTabs.filter(tab => tabIds.includes(tab.id)).map(tab => (');
  });
  it('renders positive counters for actual item entries and extension callbacks', () => {
    const item = source('./sheets/TidyItemSheet.tsx');
    expect(tabs).toContain('tab.itemCount?.(context) ?? 0');
    expect(tabs).toContain('itemCount > 0');
    expect(tabs).toContain('tab-title-count font-label-medium theme-dark');
    expect(item).toContain('item.activities?.length ?? 0');
    expect(item).toContain('item.advancements?.length ?? 0');
    expect(item).toContain('item.effects?.length ?? 0');
  });
  it('retains host permission checks and native bounded death save adjustments', () => {
    expect(header).toContain('if (canResetSaves) void actions.resetDeathSaves()');
    expect(header).toContain('Math.max(0, character.deathSaves.failures - 1)');
    expect(header).toContain('Math.min(3, character.deathSaves.failures + 1)');
    expect(header).toContain('Math.max(0, character.deathSaves.successes - 1)');
    expect(header).toContain('Math.min(3, character.deathSaves.successes + 1)');
    expect(header).toContain('exhaustionBarFocused && canEdit && ctx.api.config.showExhaustionBar');
    expect(header).toContain('aria-pressed={i === ctx.exhaustion}');
  });
});


describe('retained tab lifecycle', () => {
  it('keeps visited panels in Activity and destroys unavailable panels', () => {
    const panel = source('./components/TidyPersistentTab.tsx');
    expect(panel).toContain('available ? <RetainedTab');
    expect(panel).toContain('if (!visited && !active) return null');
    expect(panel).toContain("<Activity mode={active ? 'visible' : 'hidden'}>");
    expect(panel).toContain('hidden: !active');
    expect(panel).toContain('inert: !active');
  });
  it('keeps hidden inventory panels out of the visible layout', () => {
    const css = source('../css/foundry-bridge.css');
    expect(css).toContain('.tidy-tab[hidden]');
    expect(css).toContain(':has(> .tidy-tab.inventory.active)');
    const inventory=source('./tabs/InventoryTab.tsx');
    expect(inventory).toContain('const active=useTabPanelActive()');
    expect(inventory).toContain('selected!==null&&active&&visibleInventoryRow');
    expect(inventory).toContain('sheet:item&&ctx.slots.inventoryItemSheet');
    expect(inventory).toContain('useInventoryInspector(ctx,controls,sections)');
  });
});


describe('native actor sidebar preferences', () => {
  it('uses upstream defaults and the scoped setting for the primary tab', () => {
    const toggle = source('./components/ActorSidebarToggle.tsx');
    expect(toggle).toContain("actorType === 'character' && tabId !== 'attributes'");
    expect(toggle).toContain("store.get('sidebarExpansionState')");
    expect(toggle).toContain('[tabId]: !read(current)');
    expect(source('./TidyCharacterSheet.tsx')).toContain("useActorSidebarPreference('character', selectedTabId)");
    expect(source('./sheets/TidyNpcSheet.tsx')).toContain("useActorSidebarPreference('npc', tabSelection.selectedTabId)");
    expect(source('./sheets/TidyVehicleSheet.tsx')).toContain("useActorSidebarPreference('vehicle', tabSelection.selectedTabId)");
  });
  it('places the vehicle sidebar outside the retained statblock panel', () => {
    const vehicle = source('./sheets/TidyVehicleSheet.tsx');
    expect(vehicle.indexOf('data-tidy-sheet-part="sidebar-container"')).toBeLessThan(vehicle.indexOf('<div className={tabSelection.contentsClass}'));
    expect(vehicle).not.toContain('vehicle-statblock-layout');
  });
});


describe('native character sidebar navigation', () => {
  it('uses the upstream default favorites and combined skills/traits tabs', () => {
    const config = source('./components/CharacterSidebarTabs.tsx');
    expect(normalizeSidebarTabs(undefined)).toEqual(['favorites', 'skills-and-traits']);
    expect(config).toContain('normalizeSidebarTabs');
    expect(config).toContain('characterSidebarSelection');
    expect(config).toContain('data-action="openSidebarTabConfiguration"');
  });
  it('uses the shared tab strip and retained content with conditional icons', () => {
    const sidebar = source('./TidySidebar.tsx');
    expect(sidebar).toContain('showIcons={tabs.length < 3}');
    expect(sidebar).toContain('tabCssClass="button button-secondary button-toggle"');
    expect(sidebar).toContain('ctx.canEdit && ctx.unlocked && <CharacterSidebarConfiguration');
    expect(sidebar).toContain('<TidyPersistentTab key={tab.id}');
    expect(sidebar).toContain("useTidySetting('characterSkillsExpanded')");
  });
});


describe('native sidebar favorites', () => {
  it('resolves live favorites in stored order with native row classes', () => {
    const favorites = source('./components/CharacterFavorites.tsx');
    expect(favorites).toContain("liveSheetPins(ctx, 'actions', '')");
    expect(favorites).toContain('[...ctx.favorites].flatMap');
    expect(favorites).toContain('data-tidy-sheet-part="favorite-entry"');
    expect(favorites).toContain('button button-borderless favorite-button');
    expect(favorites).toContain('spellSlotIntent(character.id, pool, change, canEdit)');
    expect(favorites).toContain('ctx.roller?.attack(attack)');
    expect(favorites).toContain('actions.rollSkill(skill.key)');
    expect(favorites).toContain('actions.toggleCondition(condition, active)');
    expect(favorites).toContain('visible && inspecting !== null');
  });
});


describe('native proficiency indicators and configuration', () => {
  it('preserves the native four proficiency states without mutating derived values', () => {
    const indicator = source('./components/ProficiencyIndicator.tsx');
    expect(indicator).toContain('0 | 0.5 | 1 | 2');
    expect(indicator).toContain('button button-borderless button-icon-only proficiency');
    expect(indicator).toContain('data-proficiency={String(value)} disabled');
    expect(source('./components/SavingThrowsCard.tsx')).toContain('<ProficiencyIndicator value={ability.saveProficient ? 1 : 0}');
  });
  it('uses existing editors only when available and permitted', () => {
    const config = source('./components/SkillConfiguration.tsx');
    expect(config).toContain('ctx.canEdit && ctx.unlocked && visible && panelActive');
    expect(config).toContain('ctx.isGm && !!ctx.slots.adjustments');
    expect(config).toContain("navigate('features')");
    expect(config).toContain("navigate('effects')");
    expect(config).toContain('node?.close()');
  });
});


describe('native character trait entries', () => {
  it('keeps native label/end configuration and only exposes permitted editors', () => {
    const row = source('./components/ActorTraitListEntry.tsx');
    expect(row).toContain('!ctx.canEdit || !ctx.unlocked || !ctx.selectTab');
    expect(row).toContain('ctx.isGm && ctx.slots.adjustments');
    expect(row).toContain("configButtonLocation === 'label'");
    expect(row).toContain("configButtonLocation === 'end'");
    expect(row).toContain('const custom = !!onConfigure && !!ctx?.canEdit && ctx.unlocked');
    expect(row).toContain('if (!entries.length && !target && !custom && !draftConfiguration) return null');
    expect(row).toContain('disabled={draftConfiguration.disabled}');
    expect(row).toContain('(target || custom) && visible');
    expect(row).toContain('if (!ctx?.canEdit || !ctx.unlocked || !visible) return');
    expect(row).toContain('data-tooltip-direction="UP"');
  });
  it('presents host-derived damage reductions and keeps native trait group order', () => {
    const sidebar = source('./TidySidebar.tsx');
    expect(sidebar).toContain('defenses.damageReductions !== undefined');
    expect(sidebar).toContain('value: entry.amount');
    expect(sidebar).toContain('title: entry.source?.name');
    expect(sidebar.indexOf('trait="dv"')).toBeLessThan(sidebar.indexOf('trait="dm"'));
    expect(sidebar.indexOf('trait="dm"')).toBeLessThan(sidebar.indexOf('trait="armor"'));
    expect(sidebar.indexOf('trait="weapon"')).toBeLessThan(sidebar.indexOf('trait="languages"'));
  });
});


describe('native identity progression rows', () => {
  it('resolves progression sources by kind and id and preserves native subclass hierarchy', () => {
    const rows = source('./components/CharacterIdentityRows.tsx');
    expect(rows).toContain('source.kind === kind && source.id === id');
    expect(rows).toContain('list-entry list-sub-entry');
    expect(rows).toContain('icon-class-original');
    expect(rows).toContain('sheet.level < 20');
    expect(rows).toContain('const editing = canBuild && ctx.unlocked');
    expect(rows).toContain('ctx.setDetail');
  });
  it('forwards only the active Features panel request and consumes it by identity', () => {
    expect(source('./tabs/FeaturesTab.tsx')).toContain('progressionRequest: panelActive ? ctx.progressionRequest : undefined');
    expect(source('./TidyCharacterSheet.tsx')).toContain('previous === request ? undefined : previous');
    expect(source('./TidyCharacterSheet.tsx')).toContain("selectTab('features')");
  });
});


describe('native saving throw card', () => {
  it('preserves native column ordering, roll metadata and active concentration', () => {
    const card = source('./components/SavingThrowsCard.tsx');
    expect(card).toContain('savingThrowReadingOrder(ctx.abilities).map');
    expect(card).toContain('{showConcentration && <ConcentrationRow ctx={ctx} />}');
    expect(card).toContain('active-concentration-icon');
    expect(card).toContain('data-tidy-sheet-part="ability-save-roller"');
    expect(card).toContain('ctx.roller?.rollWithMode');
    expect(card).toContain('ctx.actions.rollConcentration()');
    expect(card).toContain('Rolagem manual de Constituição');
    expect(source('./tabs/AttributesTab.tsx')).toContain('<SavingThrowsCard ctx={ctx} />');
  });
});


describe('native secondary actor saving throws', () => {
  it('shares native header cells and retains unknown saves as unknown', () => {
    const cell = source('./components/SecondaryAbilityScore.tsx');
    expect(cell).toContain('data-tidy-sheet-part="ability-save-roller"');
    expect(cell).toContain("useTidySetting('swapAbilityScoreAndBonus')");
    expect(cell).toContain("saveParts?.value ?? '—'");
    expect(cell).toContain('disabled={!onSave || !saveParts}');
    expect(cell).toContain('fas fa-shield-heart');
  });
  it('uses NPC statblock saves and token control, and does not invent vehicle saves', () => {
    const npc = source('./sheets/TidyNpcSheet.tsx');
    const vehicle = source('./sheets/TidyVehicleSheet.tsx');
    expect(npc).toContain('monsterSaveBonus(creature, ab)');
    expect(npc).toContain('proficient={creature.saveProficiencies?.[ab] === true}');
    expect(npc).toContain('onSave={canRoll ?');
    expect(vehicle).toContain('save={vehicle.saves?.[ab]}');
    expect(vehicle).toContain('isGm && onRollSave && vehicle.saves?.[ab] !== undefined');
    expect(vehicle).not.toContain('vehicle.abilities?.[ab] ?? 10');
  });
});


describe('native NPC trait hierarchy', () => {
  it('renders the native trait sequence and source-specific defense data', () => {
    const traits = source('./components/NpcTraits.tsx');
    const order = ['traits-speeds', 'traits-senses', 'traits-size', '<NpcTraitCreatureType creature=', 'traits-resistances', 'traits-damage-immunities', 'traits-condition-immunities', 'traits-vulnerabilities', 'traits-damage-modification', 'traits-languages', 'traits-gear'];
    const positions = order.map(entry => traits.indexOf(entry));
    expect(positions.every((position, i) => position >= 0 && (i === 0 || position > positions[i - 1]!))).toBe(true);
    expect(traits).toContain('const defenses = effective ?? base');
    expect(traits).toContain('const senseSource = effective?.senseEntries !== undefined ? effective : base');
    expect(traits).toContain('senseSource.senseEntries.map');
    expect(traits).toContain('npcMovementPills(effective?.speed ?? creature.speed)');
    expect(traits).toContain('if (value === undefined) return []');
    expect(traits).toContain('if (creature.telepathy !== undefined)');
    expect(traits).not.toContain('data-action="showConfiguration"');
    const npc = source('./sheets/TidyNpcSheet.tsx');
    expect(npc).toContain('base={loadedBlock?.defenses} effective={effectiveDefenses}');
    expect(npc.indexOf('<NpcTraits creature=')).toBeLessThan(npc.indexOf('<NpcSkillsCard block='));
  });
});


describe('native NPC skills and legendary resources', () => {
  it('uses host skill entries and only published rows by default', () => {
    const card = source('./components/NpcSkillsCard.tsx');
    expect(card).toContain('block.skillEntries ?? SKILLS.flatMap');
    expect(card).toContain('rows.filter(row => row.listed || (editing && row.key === selected))');
    expect(card).toContain('draft ? npcDraftSkillRows(draft.value) : npcSkillRows(block)');
    expect(card).toContain("useTidySetting('npcSkillsExpanded')");
    expect(card).toContain('data-tidy-sheet-part="skill-roller"');
    expect(card).toContain("row.passive ?? '—'");
  });
  it('uses shared resource identifiers and never fabricates remaining uses', () => {
    const tracker = source('./components/NpcLegendaries.tsx');
    expect(tracker).toContain("import { LEGENDARY_ACTIONS_ID, LEGENDARY_RESISTANCE_ID } from 'rules-engine/monster-uses'");
    expect(tracker).toContain('limit.lairCount ?? limit.count');
    expect(tracker).toContain('spent === undefined ? undefined');
    expect(tracker).toContain("pool.remaining ?? '—'");
    const npc = source('./sheets/TidyNpcSheet.tsx');
    expect(source('./components/NpcStatblockTables.tsx')).toContain('(!isLegendary || sharedLegendary !== 0)');
    expect(npc).toContain('if (resourcePending.current) return');
    expect(npc).toContain('canSetLair={!stored && isGm && !!resourceUses}');
  });
});


describe('native NPC statblock tables', () => {
  it('uses the shared action bar and native item rows rather than a parallel statblock layout', () => {
    const tables = source('./components/NpcStatblockTables.tsx');
    expect(source('./sheets/TidyNpcSheet.tsx')).toContain("useItemTableControls(sheetId, 'statblock', 'npc', canConfigureNpc)");
    expect(source('./sheets/TidyNpcSheet.tsx')).toContain("renderAdvanced(draft, changeDefinition, draftDisabled, theme, statblockControls");
    expect(tables).toContain('controls.orderSections(entries)');
    expect(tables).toContain('<TidyItemRow');
    expect(tables).toContain('legendaries cards-container flexrow');
    expect(tables).toContain('controls.layout.sections.hidden.includes(LEGENDARIES_SECTION)');
    expect(tables).toContain('spent === undefined ? undefined');
    expect(tables).toContain('Registrar gasto (sem executar ação)');
    expect(tables).toContain('feature.description');
  });
  it('shares spell tables between statblock and spellbook and groups multi-cast actions', () => {
    const tables = source('./components/NpcStatblockTables.tsx');
    expect(tables).toContain("'multi:' + spell.action!.id");
    expect(tables).toContain('choices.filter(spell => spell?.replaces).length <= 1');
    expect(tables).toContain('onCast(spellId, entry.action?.id, extra, effects)');
    const sheet = source('./sheets/TidyNpcSheet.tsx');
    expect(sheet).toContain('<NpcStatblockContents');
    expect(sheet).toContain('<NpcSpellbookContents');
    expect(sheet).toContain('runSpellResource(() => api.adapter.monsterCast(tokenId, spellId, actionId, extraSpellIds, effects))');
  });
});


describe('NPC host combat action rows', () => {
  it('only exposes actions supplied by the host and keeps spending separate from execution', () => {
    const rows = source('./components/NpcStatblockTables.tsx');
    expect(rows).toContain('combatActions?.actionIds.includes(feature.id) === true');
    expect(rows).toContain('onUse={canExecute ? openCombat : undefined}');
    expect(rows).toContain('!resources.pending && info?.available !== 0 && !legendaryExhausted');
    expect(rows).toContain('Registrar gasto (sem executar ação)');
    expect(rows).toContain('combatActions.render({ actionId: feature.id, pending: resources.pending, legendaryExhausted, execute })');
  });
  it('dismisses the inline action when hidden or no longer eligible', () => {
    const rows = source('./components/NpcStatblockTables.tsx');
    expect(rows).toContain('if (!panelActive && activeAction !== null) selectAction(null)');
    expect(rows).toContain('!controls.collapsed.has(section.key)');
    expect(rows).toContain('!controls.layout.sections.hidden.includes(section.key)');
    expect(source('./sheets/TidyNpcSheet.tsx')).toContain('combatActions={canEdit && resourceUses ? combatActions : undefined} execute={runResourceAction}');
  });
});


describe('host-resolved NPC forms', () => {
  it('requires a matched block instead of loading the original creature for a transformation', () => {
    const npc = source('./sheets/TidyNpcSheet.tsx');
    expect(npc).toContain('transformed && !resolvedBlockKey ? null');
    expect(npc).toContain('if (providedBlock !== undefined || !monsterId || transformed) return');
    expect(npc).toContain('(!transformed || !!resolvedBlockKey) ? token.uses : undefined');
    expect(npc).toContain('Forma: {formLabel}');
    expect(npc).toContain('props.token ? undefined : props.block?.creature.id');
    expect(npc).toContain('<NpcStatblockContents key={resolvedBlockKey ?? creature.id}');
    expect(npc).toContain('<NpcSpellbookContents key={resolvedBlockKey ?? creature.id}');
  });
});


describe('NPC form control slot', () => {
  it('keeps authorized form controls reachable from the window even while the block is unavailable', () => {
    const npc = source('./sheets/TidyNpcSheet.tsx');
    expect(npc).toContain('{canEdit && !unlocked && token?.characterId === null && formControls &&');
    expect(npc).toContain('<NpcFormControl controls={formControls} pending={resourceBusy} execute={runResourceAction} error={errorBanner}');
    const control = source('./components/NpcFormControl.tsx');
    expect(control).toContain('className="header-control"');
    expect(control).toContain('className="tidy-skill-config"');
    expect(control).toContain('controls.render({ pending, execute })');
    expect(control).toContain('event.stopPropagation(); close();');
  });
});


describe('contextual NPC roll integration', () => {
  it('sends typed targets and declarations rather than client-derived modifiers', () => {
    const npc = source('./sheets/TidyNpcSheet.tsx');
    expect(npc).toContain('onNpcRoll({ target, mode, visibility: secretRoll');
    expect(npc).toContain('runResourceAction(() => onNpcRoll');
    expect(npc).toContain("requestRoll({ kind: 'ability', ability: ab }");
    expect(npc).toContain("requestRoll({ kind: 'save', ability: ab }");
    expect(npc).toContain("requestRoll({ kind: 'skill', skill: key }");
    expect(npc).toContain("requestRoll({ kind: 'initiative' }");
    expect(npc).toContain('const canRoll = canEdit && !resourceBusy');
    expect(npc).toContain("onRollAdvantage: () => requestRoll(target, label, base, 'advantage')");
    expect(source('./components/NpcSkillsCard.tsx')).toContain("onRollWithMode(row.key, 'disadvantage')");
    expect(source('./components/SecondaryAbilityScore.tsx')).toContain('onContextMenu={onSaveMenu}');
  });
});


describe('contextual NPC modifier previews', () => {
  it('keeps the published values and uses host-supplied preview markers and breakdowns', () => {
    const npc = source('./sheets/TidyNpcSheet.tsx');
    expect(npc).toContain('const previews = contextualRoll ? rollPreviews : undefined');
    expect(npc).toContain('checkPreview={previewFor(');
    expect(npc).toContain('savePreview={previewFor(');
    expect(npc).toContain('previews={previews} onInspect=');
    const details = source('./components/NpcRollDetails.tsx');
    expect(details).toContain('if (!preview) return null');
    expect(details).toContain('preview.advantage.length && preview.disadvantage.length');
    expect(details).toContain('preview.parts.map');
    expect(details).toContain('signed(preview.modifier)');
    expect(details).toContain('preview.bonusDice.map');
    expect(details).toContain('preview.reminders.map');
    expect(details).toContain('Nenhum valor contextual foi presumido');
    const skills = source('./components/NpcSkillsCard.tsx');
    expect(skills).toContain('splitModifier(npcDisplayedModifier(row.bonus, preview) ?? row.bonus)');
    expect(skills).toContain('onRoll(row.key, row.bonus)');
    expect(skills).toContain("npcRollTooltip(preview, 'Modificador do bloco: ' + row.bonus)");
    expect(details).toContain('preview && Number.isFinite(preview.modifier) ? preview.modifier : base');
  });
});


describe('native NPC biography', () => {
  it('keeps catalog notes separate from private synchronized fields and journals', () => {
    const npc = source('./sheets/TidyNpcSheet.tsx');
    const biography = source('./components/NpcBiography.tsx');
    expect(npc).toContain('const canEdit = canEditSheet && !stored');
    expect(npc).toContain('const privateAccess = canEditSheet && token?.characterId === null');
    expect(npc).toContain('const committedBiography = privateAccess');
    expect(npc).toContain('const committedJournal = privateAccess');
    expect(npc).toContain("journalKey + ':biography-draft'");
    expect(npc).toContain("api.adapter, 'npc'");
    expect(npc).toContain('<NpcBiography creature={creature}');
    expect(npc).toContain('<JournalPages');
    expect(npc).toContain("unlocked={privateMode('biography')}");
    expect(biography).toContain('normalizeBiography(committed)');
    expect(source('./tabs/SyncedJournalTab.tsx')).toContain('journal-entry-viewer');
    expect(biography).toContain('biography-editor-container collapsible-editor');
    expect(biography).toContain('flexible-editor-container singleton');
    expect(biography).toContain('Notas do bloco (compêndio)');
    expect(biography).toContain('editor.conflicts.length > 0');
    expect(biography).toContain('committed?.[key]');
    expect(biography).not.toContain('dangerouslySetInnerHTML');
    expect(source('./biography.ts')).toContain("target === 'npc' ? adapter.updateNpcBiography");
  });
});
