/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
describe('secondary actor Quadrone parity', () => {
  it.each(['Group', 'Faction', 'Encounter'])('%s has header and member portraits', (name) => {
    const sheet = source(`./sheets/Tidy${name}Sheet.tsx`);
    expect(name === 'Group' ? source('./sheets/GroupPresentation.tsx') : sheet).toContain('secondary-actor-portrait');
    expect(sheet).toContain(name === 'Group' ? 'actor-image-container' : 'secondary-member-name-cell');
    expect(sheet).toContain("<TidyPersistentTab active={tabSelection.isTabActive('members')}");
    expect(sheet).toContain("<div {...tabPanelAttributes('members', tabSelection.isTabActive('members'), 'tidy-tab members')}>");
  });
  it('uses compact member HP meters without revealing unknown HP', () => {
    const group = source('./sheets/TidyGroupSheet.tsx');
    expect(group).toContain('meter meter-small progress hit-points');
    expect(group).toContain('if (m.hpKnown === false) return unknown');
    expect(group).toContain('m.canObserve !== false && m.hpKnown !== false');
    expect(group).toContain('m.canObserve === false ? <span className="color-text-disabled">—</span> : <GroupMemberCell');
    expect(group).toContain('visibleItemColumns(groupMemberColumns');
  });
  it('uses encounter difficulty and current-turn styling', () => {
    const encounter = source('./sheets/TidyEncounterSheet.tsx');
    expect(encounter).toContain('difficulty-block theme-dark');
    expect(encounter).toContain('current-turn');
    expect(encounter.split('encounter-initiative-column').length - 1).toBe(2);
  });
  it('uses responsive vehicle abilities and native sidebar structure', () => {
    const vehicle = source('./sheets/TidyVehicleSheet.tsx');
    expect(vehicle).toContain('useCharacterAbilityLayout(headerRef');
    expect(vehicle).toContain('vehicle-sidebar flexcol');
    expect(vehicle).toContain("<TidyPersistentTab active={tabSelection.isTabActive('crew')}");
    expect(vehicle).toContain("<div {...tabPanelAttributes('crew', tabSelection.isTabActive('crew'), 'tidy-tab crew-and-passengers')}>");
  });
});
