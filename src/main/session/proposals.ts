import { type DamagePart, damagePartsOf, type DamageResult } from 'rules-engine';
import { type PatchOp, type PendingSave, toPointer } from '../../shared/protocol';

/**
 * Proposta de dano para o mestre aplicar (nota 0036), com o dano por tipo
 * depois das defesas, para as reações ao dano (nota 0088).
 */
export function proposalOp(proposalId: string, entryId: string, target: { id: string; name: string }, damage: DamageResult | { total: number; parts: DamagePart[] }): PatchOp {
  const parts = 'parts' in damage ? damage.parts : damagePartsOf(damage.instances);
  return { op: 'add', path: toPointer('proposals', proposalId), value: { id: proposalId, entryId, targetTokenId: target.id, targetName: target.name, amount: damage.total, parts } };
}

/** O dano de uma salvaguarda que espera (Resistência Lendária, inspiração): o da falha e o do sucesso, com as partes. */
export function pendingDamage(proposalId: string, failed: DamageResult, saved: DamageResult): NonNullable<PendingSave['damage']> {
  return { proposalId, failed: failed.total, saved: saved.total, failedParts: damagePartsOf(failed.instances), savedParts: damagePartsOf(saved.instances) };
}
