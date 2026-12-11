import { describe, expect, it } from 'vitest';
import { npcConditionImmunities } from './npc-condition-immunities';
import { CONDITION_LABEL } from '../labels';
import { npcDisplayedModifier, findNpcRollPreview } from '../components/NpcRollDetails';
import type { NpcRollPreview } from '../host-api';

describe('NPC snapshot presentation', () => {
  it('matches only explicit effective defense IDs or exact labels', () => {
    expect(npcConditionImmunities(undefined)).toEqual([]);
    expect(npcConditionImmunities(['poisoned', CONDITION_LABEL.poisoned, 'not poisoned'])).toEqual([{condition: 'poisoned'}]);
    expect(npcConditionImmunities([CONDITION_LABEL.exhaustion])).toEqual([{condition:'exhaustion'}]);
  });
  it('uses unique finite previews and falls back to the published modifier', () => {
    const preview: NpcRollPreview = { target: {kind:'initiative'}, modifier: 12, mode:'normal', parts:[], advantage:[], disadvantage:[], bonusDice:[], reminders:[], rules:[] };
    expect(npcDisplayedModifier(2, findNpcRollPreview([preview], preview.target))).toBe(12);
    expect(npcDisplayedModifier(2, findNpcRollPreview([preview, preview], preview.target))).toBe(2);
    expect(npcDisplayedModifier(2, {...preview, modifier: NaN})).toBe(2);
    expect(npcDisplayedModifier(undefined)).toBeUndefined();
  });
});
