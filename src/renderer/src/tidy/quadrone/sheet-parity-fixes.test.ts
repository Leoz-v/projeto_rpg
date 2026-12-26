/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { npcSpellAvailable, type ResourceProps, type SpellRow } from './components/NpcStatblockTables';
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
});
