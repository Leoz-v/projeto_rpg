import { currentHitPoints } from 'rules-engine';
import { MAX_COMBATANTS, type Combat, type IntentData, type PatchOp, type SessionState } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { expire, ordered, triggers, turnStart } from './combat';
import { cancelRest } from './rest';

export function prepareCombat(ctx: SessionContext, data: IntentData<'combat.prepare'>): PatchOp[] {
  if (ctx.current.combat) throw violation('Já há um combate em andamento');
  const combatants = data.tokenIds.map(id => ({
    tokenId: ctx.token(id).id, initiative: 0, modifier: 0, pendingRoll: true,
    ...(data.surprisedTokenIds?.includes(id) ? { surprised: true } : {}),
  }));
  return [ctx.replaceCombat({ preparing: true, round: 1, turn: 0, combatants, effects: [] })];
}

export function beginCombat(ctx: SessionContext, gm: string): PatchOp[] {
  const combat = ctx.combat();
  if (!combat.preparing) throw violation('Combate já iniciado');
  if (combat.combatants.some(c => c.pendingRoll && !c.defeated)) throw violation('Ainda há iniciativas pendentes');
  const turn = Math.max(0, combat.combatants.findIndex(c => !c.defeated));
  const first = combat.combatants[turn];
  return [
    ...cancelRest(ctx, gm, 'Rolaram a iniciativa'),
    ctx.replaceCombat({ ...combat, preparing: false, turn }),
    ctx.appendChat({ kind: 'combat_event', ...ctx.entryBase(gm), event: 'started', round: 1 }),
    ...combat.combatants.flatMap(c => c.event ? [] : triggers(ctx, gm, ctx.current, 'initiative', c.tokenId)),
    ...(first && !first.event ? turnStart(ctx, gm, ctx.current, first.tokenId) : []),
  ];
}

export function endCombat(ctx: SessionContext, gm: string): PatchOp[] {
  const combat = ctx.combat();
  if (combat.preparing) return [ctx.replaceCombat(null)];
  const expired = expire(ctx, combat, () => true, gm);
  return [...expired.ops, ctx.replaceCombat(null), ctx.appendChat({
    kind: 'combat_event', ...ctx.entryBase(gm), event: 'ended', round: combat.round,
  })];
}

export function addEvent(ctx: SessionContext, data: IntentData<'combat.add_event'>): PatchOp[] {
  const combat = ctx.combat();
  if (combat.combatants.length >= MAX_COMBATANTS) throw violation('Limite de combatentes atingido');
  ctx.requireAsset(data.image);
  const event = {
    name: data.name,
    ...(data.image ? { image: data.image } : {}),
    ...(data.duration ? { duration: data.duration, expires: combat.round + data.duration } : {}),
  };
  const entry = { tokenId: ctx.deps.newId(), event, hidden: data.hidden, initiative: data.initiative, modifier: 0 };
  const order = ordered(ctx, [...combat.combatants, entry], combat.combatants[combat.turn]?.tokenId);
  return [ctx.replaceCombat({ ...combat, ...order })];
}

function npcDefeated(state: SessionState, id: string) {
  const token = state.tokens[id];
  if (!token || token.characterId || token.ownerIds.length) return undefined;
  if (token.npcDeathSaves) return token.dead;
  return token.dead || (!!token.hp && currentHitPoints(token.hp.max, token.hp) <= 0);
}

/** Only react to transitions. A manual GM override survives unrelated patches. */
export function syncDefeat(ctx: SessionContext, before: SessionState): PatchOp[] {
  const combat = ctx.current.combat;
  if (!combat?.options?.autoDefeat) return [];
  const enabled = before.combat?.options?.autoDefeat;
  const combatants = combat.combatants.map(c => {
    const defeated = npcDefeated(ctx.current, c.tokenId);
    if (defeated === undefined || !!c.defeated === defeated) return c;
    if (enabled && before.combat?.combatants.some(old => old.tokenId === c.tokenId)
      && defeated === npcDefeated(before, c.tokenId)) return c;
    return { ...c, defeated };
  });
  return combatants.some((c, i) => c !== combat.combatants[i]) ? [ctx.replaceCombat({ ...combat, combatants })] : [];
}

export function automateCombat(ctx: SessionContext, gm: string): PatchOp[] {
  const combat: Combat | null = ctx.current.combat;
  if (!combat?.options) return [];
  if (combat.preparing) {
    const active = combat.combatants.filter(c => !c.defeated && !c.event);
    return combat.options.autoBegin && active.length && active.every(c => !c.pendingRoll) ? beginCombat(ctx, gm) : [];
  }
  if (combat.options.autoEnd) {
    const enemies = combat.combatants.filter(c => npcDefeated(ctx.current, c.tokenId) !== undefined);
    if (enemies.length && enemies.every(c => c.defeated)) return endCombat(ctx, gm);
  }
  return [];
}
