/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
describe('character screenshot parity', () => {
  it('uses a shared spell header and row schema with optional host metadata', () => {
    const spellbook = source('./tabs/SpellbookTab.tsx');
    expect(spellbook).toContain('columns={SPELL_COLUMNS}');
    expect(spellbook).toContain('columns={visible}');
    expect(spellbook).toContain("metadata?.[key] ?? '—'");
    expect(spellbook).toContain('sheetView.spellDetails?.[spell.id]');
    expect(spellbook).toContain('metadata?.image');
    expect(source('./components/TidyItemTable.tsx')).toContain('aria-expanded={open}');
  });
  it('renders native unframed sidebar cards and a compact character mode toggle', () => {
    expect(source('./TidySidebar.tsx')).toContain('className="skills card"');
    expect(source('./TidySidebar.tsx')).not.toContain('filigree corner');
    expect(source('./TidyCharacterSheet.tsx')).toContain('character-mode-toggle');
  });
});
