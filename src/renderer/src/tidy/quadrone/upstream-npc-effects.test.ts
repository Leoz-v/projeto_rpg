/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const sheet = readFileSync(new URL('./sheets/TidyNpcSheet.tsx', import.meta.url), 'utf8');
describe('NPC effect tab host boundary', () => {
  it('uses the optional host effect panel only for linked tokens', () => {
    expect(sheet).toContain('actorEffectsPanel?: ((options:');
    expect(sheet).toContain('actorEffectsPanel?.({ draft, change: changeDefinition');
  });
  it('uses native condition switches and inline exhaustion controls without new host intents', () => {
    expect(sheet).toContain('condition-toggle-label effect-toggle');
    expect(sheet).toContain('<FieldToggle checked={isActive} disabled={!canToggle}');
    expect(sheet).toContain('api.adapter.toggleTokenCondition(tokenId, cond, isActive)');
    expect(sheet).toContain('tidy-inline-quantity-tracker');
    expect(sheet).toContain('api.adapter.setTokenExhaustion(tokenId, conditions.exhaustion + 1)');
  });
});

it('uses shared condition presentation and contextual display without altering native roll requests', () => {
  expect(sheet).toContain('npcConditionImmunities(effectiveDefenses?.conditionImmunities)');
  expect(sheet).toContain('canChangeCondition(state, conditionPermissions');
  expect(sheet).toContain('npcDisplayedModifier(creature?.initiative, initiativePreview)');
  expect(sheet).toContain("requestRoll({ kind: 'initiative' }, 'Iniciativa', creature.initiative)");
});
