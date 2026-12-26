/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { npcSpellAvailable, type ResourceProps, type SpellRow } from './components/NpcStatblockTables';
import { SheetModeToggle } from './components/SheetModeToggle';
import { sheetStyleClasses } from './theme/engine';
import { TidyActorLimitedSheet } from './sheets/TidyActorLimitedSheet';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('Quadrone sheet parity fixes', () => {
  it('excludes NPC spells with missing material supplies from availability', () => {
    const resources: ResourceProps = {
      canEdit: true,
      pending: false,
      uses: { spent: {}, lair: false },
      onChange: () => {},
    };
    const blocked: SpellRow = {
      key: 'magic_missile',
      name: 'Magic Missile',
      level: 1,
      multi: false,
      entries: [{
        spellId: 'magic_missile',
        name: 'Magic Missile',
        level: 1,
        concentration: false,
        structured: true,
        presentation: { materialProblem: 'Vela: material necessário 2, disponível 0' },
      }],
    };
    const ok: SpellRow = {
      ...blocked,
      entries: [{ ...blocked.entries[0]!, presentation: {} }],
    };
    expect(npcSpellAvailable(blocked, resources)).toBe(false);
    expect(npcSpellAvailable(ok, resources)).toBe(true);
    const multiMixed: SpellRow = {
      key: 'multi:spellcasting',
      name: 'Spellcasting',
      level: 1,
      multi: true,
      entries: [blocked.entries[0]!, ok.entries[0]!],
    };
    expect(npcSpellAvailable(multiMixed, resources)).toBe(true);
  });

  it('keeps NPC spell reference keyed independently of inventory revision', () => {
    const npcSheet = source('./sheets/TidyNpcSheet.tsx');
    expect(npcSheet).toContain('spellContextKey = token');
    expect(npcSheet).toContain('spellReference.contextKey === spellContextKey');
  });

  it('keeps encounter placement reachable when Members is hidden and suppresses unavailable Inventory rewards shortcut', () => {
    const encounter = source('./sheets/TidyEncounterSheet.tsx');
    expect(encounter).toContain("!tabSelection.isTabAvailable('members') && navigationPanel");
    expect(encounter).toContain("if (tabSelection.isTabAvailable('members')) tabSelection.selectTab('members'); onPlaceMembers()");
    expect(encounter).toContain("encounter.supportsTreasure !== false && tabSelection.isTabAvailable('inventory')");
  });

  it('guards encounter compact quantity and CR fallbacks with explicit column preferences', () => {
    const table = source('./sheets/EncounterMembersTable.tsx');
    expect(table).toContain("!hiddenColumns.includes('quantity')");
    expect(table).toContain("!hiddenColumns.includes('cr')");
    expect(table).toContain("!hiddenColumns.includes('vitals')");
  });

  it('restores flexrow sizing and shield aspect ratio for intermediate character header widths', () => {
    expect(source('./TidyHeader.tsx')).toContain('className="abilities-container-inner flexrow"');
    expect(source('../css/sheets/abilities.css')).toContain('aspect-ratio: 1 / 1.125;');
    expect(source('../css/foundry-bridge.css')).toContain('.abilities-container-inner.flexrow > *');
  });

  it('resolves theme-parchment and theme-basic root classes for header background and basic theme toggles', () => {
    expect(sheetStyleClasses({ useHeaderBackground: true, useBasicTheme: false })).toBe('');
    expect(sheetStyleClasses({ useHeaderBackground: false, useBasicTheme: false })).toBe(' theme-parchment');
    expect(sheetStyleClasses({ useHeaderBackground: true, useBasicTheme: true })).toBe(' theme-parchment theme-basic');
    expect(sheetStyleClasses({ useHeaderBackground: false, useBasicTheme: true })).toBe(' theme-parchment theme-basic');
    expect(source('./TidyCharacterSheet.tsx')).toContain('sheetStyleClasses(themeSettings)');
    expect(source('./sheets/SheetWindow.tsx')).toContain('sheetStyleClasses(themeSettings)');
  });

  it('renders formatted public biography, header copy action, and hides private journal entries on limited sheets', () => {
    const html = renderToStaticMarkup(createElement(TidyActorLimitedSheet, {
      actor: {
        id: 'npc-1',
        name: 'Acolyte',
        subtitle: 'Humanoide',
        publicBiography: '**Conhecido** na taverna.',
        sharedJournal: [
          { id: 's1', title: 'Público', content: '*Nota pública*', visibility: 'shared', revision: 1, updatedAt: 0 },
          { id: 'p1', title: 'Segredo', content: 'Texto privado do mestre', visibility: 'private', revision: 1, updatedAt: 0 },
        ],
      },
      onClose: () => {},
    }));
    expect(html).toContain('class="sheet-header');
    expect(html).toContain('aria-label="Copiar nome"');
    expect(html).toContain('<strong>Conhecido</strong>');
    expect(html).toContain('<em>Nota pública</em>');
    expect(html).not.toContain('**Conhecido**');
    expect(html).not.toContain('Texto privado do mestre');
  });

  it('places encounter portrait on the left in reversed header and keeps GM actions in one compact row', () => {
    const bridge = source('../css/foundry-bridge.css');
    const encounterCss = source('../css/sheets/encounter.css');
    expect(bridge).toContain('.actor-vitals-container { order: 2; }');
    expect(bridge).toContain('.difficulty-block { order: 0; }');
    expect(encounterCss).toContain('flex-wrap: nowrap;');
  });

  it('gates GroupDetails behind unlocked edit mode while keeping rest controls visible in Play mode', () => {
    expect(source('./sheets/TidyGroupSheet.tsx')).toContain("typeof memberPanel === 'function'");
    expect(source('../../components/TidyGroupSheetHost.tsx')).toContain('<div hidden={!unlocked}><GroupDetails');
  });

  it('keeps dark-banner actor headers legible in Light Theme when parchment mode is off', () => {
    const vars = source('../css/variables.css');
    expect(vars).toContain('&:where(.application.actor:not(.theme-parchment)) :where(.window-header, .sheet-header)');
  });

  it('restores side-by-side Group sidebar layout, FA Free fallbacks, and left-aligned member cells', () => {
    const bridge = source('../css/foundry-bridge.css');
    const isolation = source('../css/host-isolation.css');
    expect(isolation).toContain('.tidy5e-sheet .abilities:where(:not(.tidy5e-embedded-panel *))');
    expect(bridge).toContain('.tidy5e-sheet.application.quadrone.group:not(.faction) .tidy-tab:is(.members, .inventory)');
    expect(bridge).toContain('flex-direction: row;');
    expect(bridge).toContain('.tidy5e-sheet .fa-rabbit-running');
    expect(bridge).toContain('.tidy5e-sheet .fa-hammer-brush');
    expect(bridge).toContain('.tidy5e-sheet.application.quadrone.faction .tidy-tab.members .tidy-table-cell.secondary-member-name-cell:not(.tidy-table-actions)');
    expect(bridge).toContain('.tidy5e-sheet.application.quadrone:is(.group, .encounter) .traits .pill');
    expect(bridge).toContain('.tidy5e-sheet.application.quadrone:is(.character, .npc, .encounter, .group, .vehicle, .faction) .tidy-table-row-v2 .item-name');
  });

  it('formats group member load weights without raw floating-point tails and separates subtitle/trait text', () => {
    expect(source('./sheets/GroupInventoryTab.tsx')).toContain('formatWeight(value)');
    expect(source('./components/CharacterSubtitle.tsx')).toContain("{' '}<span className=\"color-text-lighter font-label-medium dc\">");
    expect(source('./sheets/GroupTraitSections.tsx')).toContain("{pill.value !== undefined && <>{' '}<span>");
  });

  it('localizes default portrait shape to transparent and avoids internal asset protocol placeholders', () => {
    const editor = source('./applications/ThemeSettingsEditor.tsx');
    expect(editor).toContain("defaults.portraitShape??'transparent'");
    expect(editor).not.toContain('vtt-asset://');
    expect(source('../css/sheets/typography.css')).toContain('font-synthesis-weight: none;');
  });

  it('omits leading subtitle dots on vehicles without size and forwards portraits to faction members', () => {
    expect(source('./sheets/TidyVehicleSheet.tsx')).toContain("{index > 0 && <div className=\"divider-dot\" aria-hidden=\"true\" />}");
    expect(source('../../components/TidyFactionSheetHost.tsx')).toContain('character.portrait ? `vtt-asset://${character.portrait}` : undefined');
  });

  it('renders a consistent top-left Quadrone sliding pill lock switch and gates SheetSettingsButton in Play mode', () => {
    const locked = renderToStaticMarkup(createElement(SheetModeToggle, {
      unlocked: false,
      label: 'Alternar para Modo Edição',
      onToggle: () => {},
    }));
    const unlocked = renderToStaticMarkup(createElement(SheetModeToggle, {
      unlocked: true,
      label: 'Alternar para Modo Jogo',
      onToggle: () => {},
    }));
    expect(locked).toContain('tidy-mode-pill');
    expect(locked).toContain('aria-pressed="false"');
    expect(locked).toContain('aria-label="Alternar para Modo Edição"');
    expect(locked).toContain('title="Alternar para Modo Edição"');
    expect(locked).toContain('fa-lock');
    expect(unlocked).toContain('tidy-mode-pill active');
    expect(unlocked).toContain('aria-pressed="true"');
    expect(unlocked).toContain('title="Alternar para Modo Jogo"');
    expect(unlocked).toContain('fa-lock-open');

    const sheetWindow = source('./sheets/SheetWindow.tsx');
    expect(sheetWindow).toContain('<SheetModeToggle');
    expect(sheetWindow).toContain('{target && (!onToggleUnlocked || unlocked) && <SheetSettingsButton');
    expect(source('./TidyCharacterSheet.tsx')).toContain('<SheetModeToggle');
  });

  it('enforces strict Play-mode gating across NPC, Group, Encounter, Vehicle, and Faction sheets', () => {
    const npcSheet = source('./sheets/TidyNpcSheet.tsx');
    expect(npcSheet).toContain('const canConfigureNpc = canControlToken && token?.id !== undefined && unlocked;');
    expect(npcSheet).toContain("useItemTableControls(sheetId, 'spellbook', 'npc', canConfigureNpc)");
    expect(npcSheet).toContain("useItemTableControls(sheetId, 'inventory', 'npc', !!inventoryPanel && (isGm ? canConfigureNpc : canControlToken && token?.id !== undefined))");

    const groupSheet = source('./sheets/TidyGroupSheet.tsx');
    expect(groupSheet).toContain('canConfigure={canEditPresentation && unlocked}');
    expect(source('./sheets/GroupInventoryTab.tsx')).toContain("useItemTableControls(group.id, 'inventory', 'group', canConfigure)");

    const encounterSheet = source('./sheets/TidyEncounterSheet.tsx');
    expect(encounterSheet).toContain('<EncounterMembersTable encounter={encounter} isGm={isGm} unlocked={unlocked}');
    expect(source('./sheets/EncounterMembersTable.tsx')).toContain('const canConfigure=isGm&&unlocked;');
    expect(source('../../components/TidyEncounterSheetHost.tsx')).toContain("view.info.role === 'gm' ? { onToggleUnlocked:");

    const vehicleSheet = source('./sheets/TidyVehicleSheet.tsx');
    expect(vehicleSheet).toContain('canEdit={isGm}');
    expect(vehicleSheet).toContain('unlocked={effectiveUnlocked}');
    expect(vehicleSheet).toContain('const dragEnabled=crewActive&&effectiveUnlocked&&!!onSwitchMemberRole;');
    const vehicleHost = source('../../components/TidyVehicleSheetHost.tsx');
    expect(vehicleHost).toContain('<div hidden={!unlocked}>');
    expect(vehicleHost).toContain('{unlocked && <StockIdentification');

    const factionSheet = source('./sheets/TidyFactionSheet.tsx');
    expect(factionSheet).toContain('canEdit={isGm}');
    expect(factionSheet).toContain('unlocked={effectiveUnlocked}');
    expect(factionSheet).toContain('hidden={!effectiveUnlocked}');
    const factionHost = source('../../components/TidyFactionSheetHost.tsx');
    expect(factionHost).toContain('gm && others.length > 0 && <div hidden={!unlocked}>');
  });
});
