import type { SessionAdjustment } from './protocol';

/** Only explicitly Host-created GM adjustments qualify. Never infer legacy provenance by name. */
export function isToggleableAdjustment(record: SessionAdjustment): boolean {
  return record.gmManual === true && !record.spell && !record.feature && !record.weapon && !record.until && !record.oneAttack;
}

export function adjustmentEnabled(record: SessionAdjustment): boolean {
  return record.suspendedEffects === undefined;
}
