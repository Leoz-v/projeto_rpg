/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
describe('Upstream Attributes structure', () => {
  it('uses the original Attributes columns and shared cards with the correct filigree setting', () => {
    const attrs = source('./tabs/AttributesTab.tsx');
    expect(attrs).toContain('className="columns"');
    expect(attrs).toContain('<CharacterSkillsCards ctx={ctx} showFiligree />');
    expect(attrs).toContain('<SavingThrowsCard ctx={ctx} />');
    expect(source('./components/SavingThrowsCard.tsx')).toContain('className="saving-throws-ability-column unlist use-ability-list"');
    expect(attrs).toContain('className="character-traits"');
    const sidebar = source('./TidySidebar.tsx');
    expect(sidebar).toContain('<CharacterSkillsCards ctx={ctx} visible={expanded && selectedTabId === tab.id} />');
    expect(sidebar).toContain('showFiligree = false');
    expect(source('./components/FiligreeCard.tsx').match(/<svg\b/g)).toHaveLength(8);
  });
});

describe('Upstream skill card interaction structure', () => {
  it('shares the same menu for ability, roll and modifier controls and omits an empty skill list', () => {
    const sidebar = source('./TidySidebar.tsx');
    expect(sidebar).toContain('visibleSkills.length > 0 && <ul');
    expect(sidebar.match(/data-tooltip-direction="RIGHT"/g)).toHaveLength(2);
    expect(sidebar).toContain('characterSkillMenu({');
    expect(sidebar.match(/skillMenu\(e, skill\)/g)).toHaveLength(4);
    expect(sidebar).toContain('if (!menusEnabled) { event.preventDefault(); inspectSkill(skill); return; }');
  });
});

describe('Upstream tool card structure', () => {
  it('uses one native header trigger with an inline cog only when host configuration is available', () => {
    const sidebar = source('./TidySidebar.tsx');
    const config = source('./components/SkillConfiguration.tsx');
    expect(sidebar).toContain('<SkillConfiguration ctx={ctx} visible={visible} toolHeader={{ showFiligree }} />');
    expect(sidebar).not.toContain('skill-expand-button view-only">');
    expect(config).toContain("{toolHeader ? <div className=\"use-ability-header flexrow\">");
    expect(config).toContain("skill-expand-button' + (enabled ? '' : ' view-only')");
    expect(config).toContain('disabled={!enabled} data-action={enabled ? \'showConfiguration\' : undefined} data-trait="tool"');
    expect(config).toContain('{enabled && <i className="fa-solid fa-cog button-config"');
    expect(config).toContain('if (enabled && dialog.current && !dialog.current.open)');
    expect(config).toContain('ctx.canEdit && ctx.unlocked && visible && panelActive && (canBuild || canAdjust)');
    expect(config).toContain('{enabled && <dialog');
  });
  it('retains the original proficiency / ability / roll / modifier ordering without inventing host data', () => {
    const sidebar = source('./TidySidebar.tsx');
    const row = sidebar.slice(sidebar.indexOf('tools.map'));
    expect(row).toMatch(/<ProficiencyIndicator[\s\S]*?className="skill-ability font-label-medium color-text-gold-emphasis"[\s\S]*?disabled=\{!canRoll\} className="button button-borderless use-ability-roll-button" data-tidy-sheet-part="tool-roller"[\s\S]*?className="modifier color-text-lighter"/);
    expect(row).toContain('check ? ABILITY_LABEL[check.ability].short');
    expect(row).toContain('check ? signed(check.total)');
    expect(row).toContain('Nenhuma ferramenta conhecida.');
    expect(row).toContain("ctx.roller?.roll({ kind: 'tool', toolId: tool.id })");
    expect(row).toContain('<ToolCheckDialog');
  });
});

describe('Upstream sidebar special traits', () => {
  it('routes the native sidebar entry to the existing settings pane', () => {
    const sidebar = source('./TidySidebar.tsx');
    const row = source('./components/ActorTraitListEntry.tsx');
    const sheet = source('./TidyCharacterSheet.tsx');
    const button = source('./applications/SheetSettingsButton.tsx');
    const settings = source('./applications/SettingsDialogs.tsx');
    expect(sidebar).toContain("tab.id === 'traits' || tab.id === 'skills-and-traits'");
    expect(sidebar).toContain('!includeIdentity && <ActorTraitListEntry');
    expect(sidebar).toContain('label="Traços especiais"');
    expect(sidebar).toContain('bankedSource(ctx.view.state.bankedInspiration, ctx.character, sheet.resources)');
    expect(row).toContain('const custom = !!onConfigure && !!ctx?.canEdit && ctx.unlocked');
    expect(row).toContain('data-action={custom ? "configureTab" : "showConfiguration"}');
    expect(sheet).toContain("setRequestedSettingsPane('traits')");
    expect(sheet).toContain("if (!canEdit || !unlocked || settingsOpen) return");
    expect(sheet).toContain("isTabActive('features') && !settingsOpen");
    expect(button).toContain("localOpen || requestedPane === 'traits'");
    expect(button).toContain('initialPane={requestedPane ?? props.initialPane}');
    expect(settings).toContain("initialPane === 'traits'");
    expect(settings).toContain("pane==='traits'&&actor&&<SpecialTraitsEditor ctx={actor}/>");
  });
  it('closes the configuration dialog when the sidebar collapses', () => {
    const config = source('./components/CharacterSidebarTabs.tsx');
    expect(source('./TidySidebar.tsx')).toContain('onSave={configure} visible={expanded}');
    expect(config).toContain('if (!visible) node?.close();');
    expect(config).toContain('return () => node?.close();');
    expect(config).toMatch(/if\s*\(\s*!visible\s*\|\|\s*!draft\.length\s*\)\s*return;/);
  });
});

it('offers the native Special Traits entry point only in character Edit mode', () => {
  const attrs = source('./tabs/AttributesTab.tsx');
  expect(attrs).toContain('ctx.canEdit && ctx.unlocked && onConfigureTraits');
  expect(attrs).toContain('aria-haspopup="dialog" onClick={onConfigureTraits}');
  const sheet = source('./TidyCharacterSheet.tsx');
  expect(sheet).toContain('onConfigureTraits={openAttributesTraitSettings}');
  expect(sheet).toContain('if (!canEdit || !unlocked || settingsOpen) return;');
});
