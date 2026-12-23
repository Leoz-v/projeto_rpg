import { currentHitPoints } from 'rules-engine';
import { MAX_COMBATANTS, type Combat, type EncounterCombatPlan, type IntentData, type PatchOp, type SessionState } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { expire, ordered, rollInitiatives, triggers, turnStart } from './combat';
import { cancelRest } from './rest';

export function prepareCombat(ctx: SessionContext, gm: string, data: IntentData<'combat.prepare'>): PatchOp[] {
  if (ctx.current.combat) throw violation('Já há um combate em andamento');
  const events = (data.events ?? []).map(event => eventEntry(ctx, 1, event));
  const rolled = data.preRoll ? rollInitiatives(ctx, data) : undefined;
  const combatants = data.tokenIds.map((id, i) => ({
    tokenId: ctx.token(id).id, initiative: 0, modifier: 0, pendingRoll: true,
    ...(data.surprisedTokenIds?.includes(id) ? { surprised: true } : {}),
    ...(data.hiddenTokenIds?.includes(id) ? { hidden: true } : {}),
    ...(rolled ? { ...rolled.combatants[i], pendingRoll: false } : {}),
  }));
  const order = rolled || events.length ? ordered(ctx, [...combatants, ...events], undefined) : { combatants, turn: 0 };
  return [ctx.replaceCombat({ preparing: true, round: 1, ...order, effects: [] }),
    ...(rolled ? [ctx.appendChat({ kind: 'initiative_roll', ...ctx.entryBase(gm), results: rolled.entry })] : [])];
}

/** Saved results are authoritative; only pending live tokens roll here. */
export function prepareSavedCombat(ctx: SessionContext, gm: string, tokenIds: string[], plan: EncounterCombatPlan, preRoll: boolean): PatchOp[] {
  if (ctx.current.combat) throw violation('Já há um combate em andamento');
  const selected = tokenIds.filter(id => plan.members.find(m => m.key === id)?.include !== false);
  if (!selected.length) throw violation('Encontro sem combatentes incluídos');
  if (selected.length + plan.events.length > MAX_COMBATANTS) throw violation('Limite de combatentes atingido');
  const events = plan.events.map(event => eventEntry(ctx, 1, event));
  const missing = selected.filter(id => !plan.members.find(m => m.key === id)?.initiative);
  const rolled = preRoll && missing.length ? rollInitiatives(ctx, { tokenIds: missing,
    surprisedTokenIds: missing.filter(id => plan.members.find(m => m.key === id)?.surprised) }) : undefined;
  const combatants = selected.map(id => {
    const token = ctx.token(id);
    const entry = plan.members.find(m => m.key === id);
    const generated = rolled?.combatants.find(c => c.tokenId === id);
    const initiative = entry?.initiative?.total ?? generated?.initiative;
    return { tokenId: token.id, initiative: initiative ?? 0, modifier: entry?.initiative?.modifier ?? generated?.modifier ?? 0,
      pendingRoll: initiative === undefined || initiative === null,
      ...(entry?.hidden ? { hidden: true } : {}), ...(entry?.surprised ? { surprised: true } : {}) };
  });
  const order = ordered(ctx, [...combatants, ...events], undefined);
  return [ctx.replaceCombat({ preparing: true, round: 1, ...order, effects: [] }),
    ...(rolled ? [ctx.appendChat({ kind: 'initiative_roll', ...ctx.entryBase(gm), results: rolled.entry })] : [])];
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
  const entry = eventEntry(ctx, combat.round, data);
  const order = ordered(ctx, [...combat.combatants, entry], combat.combatants[combat.turn]?.tokenId);
  return [ctx.replaceCombat({ ...combat, ...order })];
}

export function eventEntry(ctx: SessionContext, round: number, data: IntentData<'combat.add_event'>): Combat['combatants'][number] {
  ctx.requireAsset(data.image);
  const event = {
    name: data.name,
    ...(data.image ? { image: data.image } : {}),
    ...(data.duration ? { duration: data.duration, expires: round + data.duration } : {}),
  };
  return { tokenId: ctx.deps.newId(), event, hidden: data.hidden, initiative: data.initiative, modifier: 0 };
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
    const active = combat.combatants.filter(c => !c.defeated && (!c.event || c.placeholder));
    return combat.options.autoBegin && active.length && active.every(c => !c.pendingRoll) ? beginCombat(ctx, gm) : [];
  }
  if (combat.options.autoEnd && !combat.combatants.some(c=>c.placeholder)) {
    const enemies = combat.combatants.filter(c => npcDefeated(ctx.current, c.tokenId) !== undefined);
    if (enemies.length && enemies.every(c => c.defeated)) return endCombat(ctx, gm);
  }
  return [];
}
