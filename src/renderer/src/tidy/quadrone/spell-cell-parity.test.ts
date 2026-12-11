/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
describe('Quadrone spell cell and skill presentation', () => {
  it('uses only host-supplied school and component values', () => {
    const spellbook = source('./tabs/SpellbookTab.tsx');
    expect(spellbook).toContain('const icon = schoolIcon(value)');
    expect(spellbook).toContain('<GameIcon name={icon} />');
    expect(spellbook).toContain('<SpellComponentsCell');
    expect(spellbook).toContain("metadata?.[key] ?? '—'");
    expect(spellbook).toContain('concentration={spell.concentration}');
    expect(spellbook).toContain('ritual={spell.ritual}');
    expect(spellbook).toContain('kind="spell"');
    expect(source('./components/TidyItemTable.tsx')).toContain('data-tidy-item-type={kind}');
  });
  it('exposes the existing skill menu through the ability indicator', () => {
    const sidebar = source('./TidySidebar.tsx');
    expect(sidebar).toContain('button button-borderless skill-ability');
    expect(sidebar).toContain('Opções de');
    expect(sidebar).toContain('onClick={(e) => skillMenu(e, skill)}');
    expect(sidebar).toContain('onContextMenu={(e) => skillMenu(e, skill)}');
    expect(sidebar).toContain('openMenu(event, characterSkillMenu({');
    expect(source('./context-menu/character-skill-menu.ts')).toContain('return buildSkillRollContextMenu({');
  });
});
