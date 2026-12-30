/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('Quadrone vitals and table structure', () => {
  it('preserves upstream meter, portrait and death-save selectors', () => {
    const header = source('./TidyHeader.tsx');
    for (const part of ['actor-vitals-container', 'death-save-roller']) {
      expect(header).toContain(part);
    }
    expect(header).toContain('<TidyHitDice ctx={ctx} />');
    const hitDice = source('./components/TidyHitDice.tsx');
    expect(hitDice).toContain('meter progress hit-die view-only');
    expect(hitDice).toContain('data-config="hitDice"');
    expect(hitDice).toContain('slots.hitDiceControl');
    expect(header).toContain('aria-pressed={filled}');
    expect(header).toContain('<CharacterHitPoints key={character.id} ctx={ctx} />');
    const hp = source('./components/CharacterHitPoints.tsx');
    expect(hp).toContain('hp-overlay-bar');
    expect(hp).toContain('meter progress hit-points');
  });

  it('isolates the header death-save segment from the host panel box model', () => {
    const bridge = source('../css/foundry-bridge.css');
    expect(bridge).toMatch(/\.actor-vitals-row > \.death-saves \{[^}]*border: 0;[^}]*margin: 0;[^}]*padding: 0;/);
    expect(bridge).toContain('.button-death-saves:focus-visible');
    expect(bridge).toContain('outline-offset: -2px;');
  });

  it('shares column sizing classes across inventory headers and rows', () => {
    const inventory = source('./tabs/InventoryTab.tsx');
    expect(inventory).toContain("const panel = useTabPanelAttributes('inventory')");
    expect(inventory).toContain('<div {...panel}');
    const table = source('./components/TidyItemTable.tsx');
    expect(inventory).toContain("key: 'quantity', label: 'Qtd', widthRems: 5");
    expect(inventory).toContain("key: 'weight', label: `Peso (${unitLabel})`, widthRems: 5");
    expect(inventory).toContain('columns={visible}');
    expect(table).toContain('data-tidy-column-key={column.key}');
    expect(table).toContain('aria-expanded={open}');
  });

  it('uses actual table cells for spells and restores native footer variants', () => {
    const spellbook = source('./tabs/SpellbookTab.tsx');
    expect(spellbook).toContain("const panel = useTabPanelAttributes('spellbook')");
    expect(spellbook).toContain('<div {...panel}>');
    expect(spellbook).toContain('<SpellTables');
    expect(source('./components/TidyItemTable.tsx')).toContain('tidy-table-cell primary item-label');
    const bridge = source('../css/foundry-bridge.css');
    const inventory = source('./tabs/InventoryTab.tsx');
    expect(inventory).toContain('variant="inline" draft={currencyDraft}');
    expect(inventory).toContain('variant="pinned" draft={currencyDraft}');
    expect(bridge).not.toContain('.inventory .inventory-footer.footer-pinned .currency-container');
    expect(bridge).toContain('container: tab-content / size');
    expect(source('../css/sheets/sheet-tabs/actor-inventory-tab.css')).toContain('@container tab-content (height <= 21rem)');
  });
});
