import { currentHitPoints, instanceBaseMaximum, withInstanceMaximum } from 'rules-engine';
import { endTokenConcentration } from './monster-concentration';
import { FormulaSchema, MAX_HIT_POINTS, type IntentData, type PatchOp, type Role, toPointer } from '../../shared/protocol';
import { type SessionContext, notAllowed, violation } from './context';
import { roll } from './map-tokens';

/** Reset only the instance's maximum; the published stat block is never changed. */
export function resetNpcHitPoints(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'monster.hp_reset'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
  if (token.characterId !== null || token.summon !== null || token.form || token.shift || token.monsterId !== data.monsterId || !token.hp) {
    throw violation('PV do bloco indisponíveis para este token');
  }
  if (token.npcDeathSaves && token.dead) throw violation('Reviva o PdM antes de redefinir os PV');
  const hp = token.hp;
  if (hp.max !== data.expectedHp.max || hp.damage !== data.expectedHp.damage || hp.temp !== data.expectedHp.temp || (hp.tempMax ?? 0) !== (data.expectedHp.tempMax ?? 0)) {
    throw violation('Os PV mudaram. Confira a ficha e tente novamente');
  }
  const creature = ctx.deps.creature(data.monsterId);
  if (!creature) throw violation('Bloco da criatura indisponível');
  let maximum = creature.hp.average;
  const ops: PatchOp[] = [];
  if (data.mode === 'roll') {
    const formula = FormulaSchema.safeParse(creature.hp.formula);
    if (!formula.success) throw violation('Fórmula de PV inválida ou muito longa');
    const entry = roll(ctx, playerId, { formula: formula.data, label: ('PV máximos: ' + token.name).slice(0, 100), visibility: 'gm' });
    maximum = Math.max(1, entry.total);
    ops.push(ctx.appendChat(entry));
  }
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > MAX_HIT_POINTS) throw violation('PV máximos fora do limite');
  const adjustment = hp.tempMax ?? 0;
  const effectiveMaximum = maximum + adjustment;
  if (effectiveMaximum < 1 || effectiveMaximum > MAX_HIT_POINTS) throw violation('PV máximos efetivos fora do limite');
  const oldCurrent = currentHitPoints(hp.max, hp);
  const current = data.mode === 'average' || oldCurrent === hp.max ? effectiveMaximum : Math.min(oldCurrent, effectiveMaximum);
  ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: { ...hp, max: effectiveMaximum, damage: effectiveMaximum - current } });
  if (token.dead && current > 0) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: false });
  return ops;
}

/** Ajuste temporário de máximo, separado tanto do máximo base quanto do escudo de PV temporários. */
export function adjustNpcTemporaryMaximum(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'monster.hp_temp_max'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  if (token.characterId !== null || token.monsterId === null || token.summon !== null || token.form || token.shift || !token.hp) {
    throw violation('Ajuste de PV indisponível para este token');
  }
  const base = instanceBaseMaximum(token.hp);
  if (base !== data.expectedBase || (token.hp.tempMax ?? 0) !== data.expected) throw violation('Os PV máximos mudaram; atualize a ficha');
  if (base + data.value < 1 || base + data.value > MAX_HIT_POINTS) throw violation('PV máximos efetivos fora do limite');
  const hp = withInstanceMaximum(token.hp, base, data.value);
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: hp }];
  if (currentHitPoints(hp.max, hp) === 0 && !token.dead && !token.npcDeathSaves) {
    ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: true });
    if (token.concentration) ops.push(...endTokenConcentration(ctx, playerId, token, 'dead'));
  }
  return ops;
}
