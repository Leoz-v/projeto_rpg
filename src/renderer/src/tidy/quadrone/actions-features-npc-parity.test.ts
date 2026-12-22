/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('Quadrone actions, features and NPC parity', () => {
  it('uses aligned attack columns and native expansion control', () => {
    const actions = source('./tabs/ActionsTab.tsx');
    expect(actions).toContain('columns={ATTACK_COLUMNS}');
    expect(actions).toContain('<TidyItemRow');
    expect(actions).toContain('<InventoryTables');
    expect(actions).toContain('<SpellTables');
    expect(actions).toContain('<FeatureTables');
    expect(actions).toContain('roller.damage(a.instanceId, true)');
    expect(actions).toContain("const panel = useTabPanelAttributes('actions')");
    expect(actions).toContain('<div {...panel}>');
  });

  it('uses separate expandable feature rows and summaries', () => {
    const features = source('./tabs/FeaturesTab.tsx');
    const table = source('./components/TidyItemTable.tsx');
    expect(features).toContain('<TidyItemTable');
    expect(features).toContain('<TidyItemRow');
    expect(features).toContain('summary={entry.feature.description}');
    expect(table).toContain('tidy-table-row-container');
    expect(table).toContain('editor-rendered-content');
    expect(table).toContain('aria-expanded={expanded}');
  });

  it('uses NPC challenge rating and responsive badge selectors', () => {
    const npc = source('./sheets/TidyNpcSheet.tsx');
    expect(npc).toContain('level-container challenge-rating');
    expect(npc).toContain('useCharacterAbilityLayout(headerRef, ABILITIES.length + (loyalty !== undefined ? 1 : 0), creature !== null)');
    expect(npc).toContain('loyalty !== undefined && <NpcLoyaltyBadge');
    expect(npc).toContain('<NpcSkillsCard block={loadedBlock}');
    expect(source('./components/NpcSkillsCard.tsx')).toContain('className="skill-list unlist use-ability-list"');
  });
});
