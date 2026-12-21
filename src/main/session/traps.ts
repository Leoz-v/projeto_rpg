import { createEnvironmentRollBudget } from './environment-rolls';
import { applyDamage, damageNotes, rollActionDamage, rollDice, spaceSquares, timesDice, type Trap, trapEffect, trapLevels } from 'rules-engine';
import { type ChatEntry, type GameMap, type IntentData, type MapTrap, type PatchOp, type Role, type Token, toPointer, WORLD_UNITS_PER_CELL } from '../../shared/protocol';
import { rollSaves, targetOf } from './attacks';
import { sessionCompendium } from './content';
import { type SessionContext, violation } from './context';
import { applyItemFailure } from './items';
import { worthProposing } from './monster-damage';
import { proposalOp } from './proposals';

/**
 * Armadilhas (nota 0128): o mestre dispara uma do compêndio nos tokens que
 * escolhe, ou a esconde no mapa, e ela dispara quando um token entra no
 * quadrado dela. O Host rola a salvaguarda (com o dano e as condições da
 * falha) ou propõe o dano direto (os fossos). Funções do executor da sessão.
 */

function trapOf(ctx: SessionContext, trapId: string): Trap {
  const trap = sessionCompendium(ctx).traps.find((t) => t.id === trapId);
  if (!trap) throw violation('Armadilha não encontrada no compêndio');
  return trap;
}

function requireTier(trap: Trap, tier: number): string {
  const levels = trapLevels(trap, tier);
  if (levels === undefined) throw violation(`${trap.name} não tem essa faixa de nível`);
  return levels;
}

export function triggerTrap(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'trap.trigger'>): PatchOp[] {
  ctx.requireGm(role);
  const trap = trapOf(ctx, data.trapId);
  requireTier(trap, data.tier);
  if (new Set(data.targetTokenIds).size !== data.targetTokenIds.length) throw violation('Alvo repetido');
  return fire(ctx, playerId, trap, data.tier, data.targetTokenIds.map((id) => ctx.token(id)), { hidden: false });
}

/** O efeito nos alvos: a salvaguarda (dano e condições na falha) ou o dano direto. */
function fire(ctx: SessionContext, playerId: string, trap: Trap, tier: number, targets: Token[], options: { hidden: boolean; by?: Token | undefined }): PatchOp[] {
  const effect = trapEffect(trap, tier);
  const base = ctx.entryBase(playerId);
  const notes: string[] = [];
  const budget = createEnvironmentRollBudget();
  let setupRoll: Extract<ChatEntry, { kind: 'trap_triggered' }>['setupRoll'];
  const entry = (results: Extract<ChatEntry, { kind: 'trap_triggered' }>['results'] = []): ChatEntry => ({
    kind: 'trap_triggered',
    ...base,
    trapName: trap.name.slice(0, 100),
    levels: `Níveis ${trapLevels(trap, tier) ?? trap.levels}`,
    hidden: options.hidden,
    ...(options.by ? { triggeredBy: options.by.name } : {}),
    results,
    ...(setupRoll ? { setupRoll } : {}),
    notes: notes.slice(0, 50),
  });
  // A pedra que rola: escondida, só avisa; o mestre conduz pelo painel.
  if (!effect || (options.hidden && trap.notice)) {
    notes.push(`${trap.trigger}. O mestre conduz: ${trap.duration}`);
    return [ctx.appendChat(entry())];
  }
  if (targets.length === 0) {
    notes.push('Sem alvos');
    return [ctx.appendChat(entry())];
  }
  // O dano que entra várias vezes (os dardos: 1d3), rolado uma vez para todos.
  let damage = effect.damage;
  if (effect.hits !== undefined) {
    const rolled = rollDice(effect.hits, ctx.deps.rng);
    const hits = Math.max(1, rolled.total);
    if (budget.take(rolled.rolls.length)) setupRoll = { rolls: rolled.rolls, total: hits, targetTokenIds: targets.map(t => t.id) };
    damage = damage.map((d) => ({ ...d, dice: timesDice(d.dice, hits) }));
    notes.push(`${hits} acerto(s) na falha (${effect.hits})`);
  }
  if (effect.failNote !== undefined) notes.push(`Na falha: ${effect.failNote}`);
  if (effect.area) notes.push('A área vale para quem estiver nela: o mestre escolhe os alvos');
  if (effect.save) {
    const conditions = effect.conditions;
    const saves = rollSaves(ctx, playerId, {
      actorName: trap.name,
      effect: { name: trap.name, ability: effect.save.ability, dc: effect.save.dc, damage, onSuccess: effect.onSuccess, conditions },
      targets,
      against: undefined,
      visibility: 'public',
      ...(conditions.length > 0 ? { pending: { item: { label: trap.name.slice(0, 100), conditions } } } : {}),
    });
    const failed = saves.failed.length > 0 && conditions.length > 0 ? applyItemFailure(ctx, playerId, { label: trap.name.slice(0, 100), conditions }, saves.failed, saves.entryId) : [];
    return [ctx.appendChat(entry()), ...saves.ops, ...failed];
  }
  // Sem salvaguarda (os fossos): o dano vira proposta para o mestre.
  const proposals: PatchOp[] = [];
  const results = targets.map((target) => {
    const defender = targetOf(ctx, target);
    const groups = rollActionDamage(damage, false, ctx.deps.rng);
    const damageRoll = budget.damage(groups);
    const applied = applyDamage(defender.defenses, groups.map((g) => ({ amount: g.total, type: g.type })), ctx.deps.rng);
    const proposalId = worthProposing(ctx, target, applied) ? ctx.deps.newId() : undefined;
    if (proposalId !== undefined) proposals.push(proposalOp(proposalId, base.id, target, applied));
    return { targetTokenId: target.id, targetName: target.name, total: applied.total, ...(damageRoll ? { damageRoll } : {}), defenses: [...damageNotes(applied), ...defender.reminders].slice(0, 50), ...(proposalId !== undefined ? { proposalId } : {}) };
  });
  return [ctx.appendChat(entry(results)), ...proposals];
}

export function placeTrap(ctx: SessionContext, role: Role, data: IntentData<'trap.place'>): PatchOp[] {
  ctx.requireGm(role);
  const map = ctx.map(data.mapId);
  const trap = trapOf(ctx, data.trapId);
  requireTier(trap, data.tier);
  const size = Math.max(1, Math.round(trap.size / 5));
  if (data.x + size > map.width || data.y + size > map.height) throw violation('A armadilha precisa caber no mapa');
  if (map.traps.length >= 100) throw violation('No máximo 100 armadilhas por mapa');
  const placed: MapTrap = { id: ctx.deps.newId(), trapId: trap.id, tier: data.tier, x: data.x, y: data.y, size, armed: true, triggered: 0 };
  return [{ op: 'replace', path: toPointer('maps', map.id, 'traps'), value: [...map.traps, placed] }];
}

export function armTrap(ctx: SessionContext, role: Role, data: IntentData<'trap.arm'>): PatchOp[] {
  ctx.requireGm(role);
  const map = ctx.map(data.mapId);
  if (!map.traps.some((t) => t.id === data.trapRefId)) throw violation('Armadilha não encontrada no mapa');
  return [{ op: 'replace', path: toPointer('maps', map.id, 'traps'), value: map.traps.map((t) => (t.id === data.trapRefId ? { ...t, armed: data.armed } : t)) }];
}

export function removeTrap(ctx: SessionContext, role: Role, data: IntentData<'trap.remove'>): PatchOp[] {
  ctx.requireGm(role);
  const map = ctx.map(data.mapId);
  if (!map.traps.some((t) => t.id === data.trapRefId)) throw violation('Armadilha não encontrada no mapa');
  return [{ op: 'replace', path: toPointer('maps', map.id, 'traps'), value: map.traps.filter((t) => t.id !== data.trapRefId) }];
}

/** O quadrado do token no grid, em células (o canto e o lado). */
function footprint(token: Pick<Token, 'position' | 'size'>): { x: number; y: number; side: number } {
  return { x: token.position.x / WORLD_UNITS_PER_CELL, y: token.position.y / WORLD_UNITS_PER_CELL, side: spaceSquares(token.size) };
}

function overlaps(trap: MapTrap, box: { x: number; y: number; side: number }): boolean {
  return box.x < trap.x + trap.size && box.x + box.side > trap.x && box.y < trap.y + trap.size && box.y + box.side > trap.y;
}

/**
 * Depois de um movimento (nota 0128): as armadilhas armadas em que o token
 * entrou (estava fora e ficou dentro) disparam nele, ou em todos na área
 * dela. As que não voltam a valer ficam desarmadas.
 */
export function trapsOnMove(ctx: SessionContext, playerId: string, map: GameMap, token: Token, from: Token['position']): PatchOp[] {
  const before = footprint({ position: from, size: token.size });
  const after = footprint(token);
  const sprung = map.traps.filter((t) => t.armed && overlaps(t, after) && !overlaps(t, before));
  if (sprung.length === 0) return [];
  const updated = map.traps.map((t) => (sprung.some((s) => s.id === t.id) ? { ...t, triggered: t.triggered + 1, armed: trapOf(ctx, t.trapId).resets === true } : t));
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('maps', map.id, 'traps'), value: updated }];
  for (const placed of sprung) {
    const trap = trapOf(ctx, placed.trapId);
    const targets = trap.targets === 'area' ? Object.values(ctx.current.tokens).filter((t) => t.mapId === map.id && overlaps(placed, footprint(t))) : [token];
    ops.push(...fire(ctx, playerId, trap, placed.tier, targets, { hidden: true, by: token }));
  }
  return ops;
}
