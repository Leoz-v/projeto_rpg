import { availableMonsterUses, currentHitPoints, applyHitPointChange, abilityModifier, hitDieHealing, npcHitDice, exhaustionAfterLongRest, lockedExhaustion, MIN_HP_TO_REST, monsterUsesAfterRest, npcActivityFeatures, type Creature, LEGENDARY_ACTIONS_ID, LEGENDARY_RESISTANCE_ID, type LimitedFeature, monsterSpells, monsterUsesAtTurnStart, pendingRecharges, RECHARGE_DIE, withMonsterUse } from 'rules-engine';
import { type IntentData, NO_MONSTER_USES, type PatchOp, type Role, type SessionState, type Token, toPointer } from '../../shared/protocol';
import { notAllowed, type SessionContext, violation } from './context';
import { healingBlocked } from './monster-damage';
import { npcRestActivityRecovery } from './npc-charge-state';
import { recordedDiceTerms } from './damage-playback';

/** Usos limitados e recarga dos monstros (nota 0064). Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

function creatureOfToken(ctx: SessionContext, token: Token): Creature {
  const creature = token.characterId === null ? ctx.blockOf(token) : undefined;
  if (!creature) throw violation('O token não tem bloco de monstro');
  return creature;
}

/** Ações, traços e magias por dia do bloco, onde os limites de uso ficam. */
const featuresOf = (ctx: SessionContext, creature: Creature): LimitedFeature[] => {
  const spellNames = new Map(monsterSpells(creature).flatMap(spell => spell.use ? [[spell.use.id, ctx.deps.spell(spell.spellId)?.name ?? spell.spellId] as const] : []));
  return npcActivityFeatures(creature).map(feature => ({ ...feature, name: spellNames.get(feature.id) ?? feature.name }));
};

const setSpent = (token: Token, spent: Record<string, number>): PatchOp => ({ op: 'replace', path: toPointer('tokens', token.id, 'uses', 'spent'), value: spent });

/** Gasta um uso da ação, se ela é limitada; sem usos, recusa (o mestre recupera pelo bloco). */
export function spendMonsterUse(ctx: SessionContext, token: Token, featureId: string): PatchOp[] {
  const creature = creatureOfToken(ctx, token);
  const features = featuresOf(ctx, creature);
  // Uma ação lendária gasta também um uso por rodada (nota 0069).
  const legendary = creature.legendaryActionUses !== undefined && creature.actions.some((a) => a.id === featureId && a.activation === 'legendary');
  let { spent } = token.uses;
  for (const id of legendary ? [LEGENDARY_ACTIONS_ID, featureId] : [featureId]) {
    const feature = features.find((f) => f.id === id);
    if (!feature) throw violation('Ação não encontrada no bloco do monstro');
    if (!feature.limit) continue;
    if (availableMonsterUses({ id: feature.id, limit: feature.limit }, { ...token.uses, spent }) === 0) throw violation(`${token.name}: ${feature.name} sem usos (recupere no bloco do monstro)`);
    spent = withMonsterUse(spent, id, 1);
  }
  return spent === token.uses.spent ? [] : [setSpent(token, spent)];
}

/** O monstro ainda tem Resistência Lendária. */
export function hasLegendaryResistance(ctx: SessionContext, token: Token): boolean {
  const trait = token.characterId === null ? ctx.blockOf(token)?.traits.find((t) => t.id === LEGENDARY_RESISTANCE_ID) : undefined;
  return trait?.limit !== undefined && availableMonsterUses({ id: trait.id, limit: trait.limit }, token.uses) > 0;
}

/** Gasta ou recupera um uso à mão: ações só de texto, ou a correção do mestre. */
export function changeMonsterUse(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'monster.use'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
  const creature = creatureOfToken(ctx, token);
  const feature = featuresOf(ctx, creature).find((f) => f.id === data.featureId);
  const legendary = creature.actions.some((a) => a.id === data.featureId && a.activation === 'legendary');
  if (!feature || (!feature.limit && !(legendary && data.change === 'spend'))) throw violation('Esta ação não tem usos limitados');
  if (data.change === 'spend') return spendMonsterUse(ctx, token, feature.id);
  if ((token.uses.spent[feature.id] ?? 0) === 0) throw violation(`${feature.name}: nenhum uso gasto`);
  return [setSpent(token, withMonsterUse(token.uses.spent, feature.id, -1))];
}

/** Explicit rests apply to the individual NPC; legacy calls only reset the usage record. */
export function restMonster(ctx: SessionContext, playerId: string, data: IntentData<'monster.rest'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  const creature = creatureOfToken(ctx, token);
  if (data.kind === undefined) return [setSpent(token, { ...NO_MONSTER_USES.spent })];
  const kind = data.kind === 'refresh' ? 'long' : data.kind;
  if (ctx.current.combat) throw violation('Não dá para descansar durante o combate');
  if (token.summon !== null || token.form || token.shift || !token.hp) throw violation('Descanso indisponível para este token');
  if (token.dead || currentHitPoints(token.hp.max, token.hp) < MIN_HP_TO_REST) throw violation('O monstro precisa de pelo menos 1 PV para descansar');
  const ops: PatchOp[] = [setSpent(token, monsterUsesAfterRest(featuresOf(ctx, creature), token.uses.spent, kind)), ...npcRestActivityRecovery(ctx, playerId, token, kind)];
  if (data.hitDice) {
    const spent = token.npcHitDiceSpent ?? 0;
    const pool = npcHitDice(creature.hp.formula, spent);
    const request = data.hitDice;
    if (!pool || pool.die !== request.die || pool.count !== request.expectedCount || spent !== request.expectedSpent) {
      throw violation('Dados de Vida mudaram; confira a reserva atual');
    }
    if (request.count > pool.available) throw violation('Dados de Vida insuficientes');
    const conModifier = abilityModifier(creature.abilities.con);
    const blocked = healingBlocked(ctx, token);
    let hp = token.hp;
    const rolls: PatchOp[] = [];
    for (let i = 0; i < request.count; i++) {
      const roll = ctx.deps.rng.roll(pool.die);
      const result = applyHitPointChange(hp.max, hp, { kind: 'healing', amount: blocked === undefined ? hitDieHealing(roll, conModifier) : 0 });
      hp = { ...hp, ...result.state };
      rolls.push(ctx.appendChat({ kind: 'npc_hit_die', ...ctx.entryBase(playerId), tokenId: token.id, tokenName: token.name, die: pool.die, roll, conModifier,
        healed: result.hpChange, ...recordedDiceTerms('1d' + String(pool.die), [{ sides: pool.die, value: roll }]), ...(blocked ? { blocked: blocked.slice(0, 100) } : {}) }));
    }
    ops.push({ op: 'add', path: toPointer('tokens', token.id, 'npcHitDiceSpent'), value: spent + request.count },
      { op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: hp }, ...rolls);
  }
  if (kind === 'long') {
    if ((token.npcHitDiceSpent ?? 0) > 0) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'npcHitDiceSpent'), value: 0 });
    const damage = healingBlocked(ctx, token) === undefined ? 0 : token.hp.damage;
    if (damage !== token.hp.damage || token.hp.temp !== 0) {
      ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: { ...token.hp, damage, temp: 0 } });
    }
    const exhaustion = exhaustionAfterLongRest(token.conditions.exhaustion, lockedExhaustion(token.conditions.exhaustionFrom));
    if (exhaustion !== token.conditions.exhaustion) {
      ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'conditions', 'exhaustion'), value: exhaustion });
    }
  }
  return ops;
}

/** No covil, alguns limites são maiores. */
export function setMonsterLair(ctx: SessionContext, data: IntentData<'monster.lair'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  creatureOfToken(ctx, token);
  return [{ op: 'replace', path: toPointer('tokens', token.id, 'uses', 'lair'), value: data.lair }];
}

/** Início do turno: voltam as ações lendárias e as limitadas por turno, e rola 1d6 para cada recarga gasta. Com 0 PV, nada. */
export function rechargeMonster(ctx: SessionContext, playerId: string, state: SessionState, tokenId: string): PatchOp[] {
  const token = state.tokens[tokenId];
  if (!token || token.characterId !== null || token.monsterId === null) return [];
  if (token.hp && token.hp.damage >= token.hp.max) return [];
  const creature = ctx.blockOf(token);
  if (!creature) return [];
  const features = featuresOf(ctx, creature);
  let spent = monsterUsesAtTurnStart(features, token.uses.spent);
  const ops: PatchOp[] = [];
  for (const { id, name, min } of pendingRecharges(features, spent)) {
    const roll = ctx.deps.rng.roll(RECHARGE_DIE);
    if (roll >= min) spent = withMonsterUse(spent, id, -1);
    ops.push(ctx.appendChat({ kind: 'recharge_roll', ...ctx.entryBase(playerId), tokenId, name: token.name, actionName: name.slice(0, 100), roll, min }));
  }
  return Object.keys(token.uses.spent).length === 0 ? ops : [setSpent(token, spent), ...ops];
}
