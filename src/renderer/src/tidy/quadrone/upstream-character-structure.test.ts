/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
describe('Upstream Quadrone structure (f4e01c7)', () => {
  it('does not render filigree in character sidebar skills or tools', () => {
    const sidebar = source('./TidySidebar.tsx');
    expect(sidebar).toContain('className="skills card"');
    expect(sidebar).toContain('className="tools card"');
    expect(sidebar).not.toContain('filigree-card');
    expect(sidebar).not.toContain('sidebar-favorites-label');
  });
  it('renders native expanded and compact spellcasting class cards', () => {
    const spellbook = source('./tabs/SpellbookTab.tsx');
    expect(spellbook).toContain('[false, true].map(compact');
    expect(spellbook).toContain('className="header flexshrink"');
    expect(spellbook).toContain('className="info pills flex1"');
    expect(spellbook).toContain('value preparations');
    expect(spellbook).toContain('[compactCastingCards, setCompactCastingCards] = useState(true)');
    expect(spellbook).toContain('fa-chess-queen primary-icon');
    expect(spellbook).toContain('spellbook-prep-count');
    expect(spellbook).toContain('sc.preparedSpellIds?.length');
  });
});
