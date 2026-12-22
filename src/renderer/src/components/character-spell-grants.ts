import type { DerivedSheet } from 'rules-engine';
import type { SessionAdjustment, SessionCharacter } from '../../../shared/protocol';

/** Learning a spell is not a combat status. Linked effects retain their lifecycle. */
export function isStandaloneSpellGrant(record: SessionAdjustment): boolean {
  const effects = record.suspendedEffects ?? record.effects;
  return !record.spell && !record.feature && !record.weapon && !record.until && !record.oneAttack &&
    effects.length > 0 && effects.every(effect => effect.type === 'grant_spell');
}

/** Only remove a standalone single-spell grant, never a class, feat, item or mixed adjustment.
 * The derived sheet uses sequential adjustment source IDs; dispatch the real stored UUID.
 */
export function removableSpellGrant(character: SessionCharacter, casting: DerivedSheet['spellcasting'],
  row: { id: string; sourceKey?: string; sourceLabel?: string }): string | undefined {
  if (!row.sourceKey?.startsWith('spell:grant:')) return undefined;
  const grants = casting.granted.filter(grant => grant.spellId === row.id &&
    grant.source.kind === 'adjustment' && grant.source.name === row.sourceLabel);
  return character.adjustments.find((record, index) => {
    const effect = record.effects[0];
    return isStandaloneSpellGrant(record) && !record.suspendedEffects && record.effects.length === 1 &&
      effect?.type === 'grant_spell' && effect.spellId === row.id &&
      grants.some(grant => grant.source.id === 'adjustment_' + String(index + 1) && grant.source.name === record.name);
  })?.id;
}
