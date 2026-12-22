import { currentHitPoints } from 'rules-engine';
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
  if (hp.max !== data.expectedHp.max || hp.damage !== data.expectedHp.damage || hp.temp !== data.expectedHp.temp) {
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
  const oldCurrent = currentHitPoints(hp.max, hp);
  const current = data.mode === 'average' || oldCurrent === hp.max ? maximum : Math.min(oldCurrent, maximum);
  ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: { max: maximum, damage: maximum - current, temp: hp.temp } });
  if (token.dead && current > 0) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: false });
  return ops;
}
