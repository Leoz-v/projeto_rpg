import { recordedDiceTerms } from './damage-playback';
import { applyHitPointChange, currentHitPoints, type MonsterBoost, rollDice, sizeAtMost, type Swallow } from 'rules-engine';
import { type ChatEntry, type IntentData, MAX_ADJUSTMENTS, type PatchOp, type Role, type SessionAdjustment, type SessionState, type Token, toPointer } from '../../shared/protocol';
import { forceSave, makeAttack } from './attacks';
import { untilNextTurn } from './conditions';
import { type SessionContext, notAllowed, violation } from './context';
import { activeOf, healingBlocked, traitDamage } from './monster-damage';
import { spendMonsterUse } from './monsters';
import { ConditionLedger, imposeConditions, liftConditions } from './spell-effects';
import { changeCharacterHp } from './vitality';

/**
 * Efeitos diretos das ações de monstro (nota 0097): War Cry, Shimmering
 * Shield, Vanish, Psychic Drain e Rampage no alvo escolhido no mapa, e o
 * Swallow (com ou sem salvaguarda) e a digestão no turno do monstro. Funções
 * do executor da sessão (`HostSession`), sobre o `SessionContext`.
 */

/** Quantos o monstro já engoliu. */
function swallowedBy(state: SessionState, actor: Token): Token[] {
  return Object.values(state.tokens).filter((t) => t.id !== actor.id && activeOf(state, t).some((c) => c.by === actor.id && c.swallowed === true));
}

/**
 * Antes de engolir: o alvo precisa estar Agarrado pelo monstro (o Agarrado
 * posto à mão, sem quem agarra, vale) e caber na boca dele.
 */
export function checkSwallow(ctx: SessionContext, actor: Token, swallow: Swallow, targets: readonly Token[]): void {
  for (const target of targets) {
    const grapples = activeOf(ctx.current, target).filter((c) => c.condition === 'grappled');
    if (grapples.length === 0 || grapples.every((c) => c.by !== undefined && c.by !== actor.id)) throw violation(`${target.name} não está Agarrado por ${actor.name}`);
  }
  if (swallowedBy(ctx.current, actor).length + targets.length > swallow.capacity) throw violation(`${actor.name} engole até ${swallow.capacity} de uma vez`);
}

/** Engole o alvo: sai de Agarrado e fica com as condições, marcadas como engolido pelo monstro (a digestão as acha). */
export function swallowOne(ctx: SessionContext, playerId: string, ledger: ConditionLedger, actor: Token, name: string, swallow: Swallow, target: Token, fromSave?: string): { ops: PatchOp[]; notes: string[] } {
  if (!sizeAtMost(target.size, swallow.maxSize)) return { ops: [], notes: ['Grande demais para ser engolido'] };
  const source = `${name} (${actor.name})`;
  const lifted = liftConditions(ctx, playerId, ledger, target, ['grappled'], source);
  const imposed = imposeConditions(ctx, playerId, ledger, target, swallow.conditions, { by: actor.id, swallowed: true, ...(fromSave !== undefined ? { fromSave } : {}) }, source);
  return { ops: [...lifted.ops, ...imposed.ops], notes: ['Engolido', ...imposed.notes, ...(swallow.note !== undefined ? [swallow.note] : [])] };
}

/** A digestão no início ou no fim do turno do monstro: o dano em quem ele engoliu, proposto ao mestre. */
export function digest(ctx: SessionContext, playerId: string, state: SessionState, token: Token, at: 'turn_start' | 'turn_end'): PatchOp[] {
  if (token.dead) return [];
  const creature = ctx.blockOf(token);
  const swallowed = swallowedBy(state, token).filter((t) => !t.dead);
  if (!creature || swallowed.length === 0) return [];
  return creature.actions.flatMap((a) => {
    const swallow = (a.kind === 'save' || a.kind === 'text') && a.swallow;
    return swallow && swallow.digest.at === at ? traitDamage(ctx, playerId, token, a.name, swallow.digest.damage, swallowed, { visibility: 'public' }) : [];
  });
}

export function monsterAct(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'monster.act'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
  const creature = ctx.blockOf(token);
  const action = creature?.actions.find((a) => a.id === data.actionId);
  if (action?.kind !== 'text' || (!action.boost && !action.swallow)) throw violation('Ação sem efeito direto no bloco do monstro');
  if (token.dead) throw violation(`${token.name} está morto`);
  if (ctx.conditionsOf(token).conditions.has('incapacitated')) throw violation(`${token.name} está Incapacitado`);
  const target = data.targetTokenId !== undefined ? ctx.token(data.targetTokenId) : token;

  if (action.swallow) {
    if (target.id === token.id) throw violation('Escolha quem engolir');
    checkSwallow(ctx, token, action.swallow, [target]);
    const useOps = spendMonsterUse(ctx, token, action.id);
    const done = swallowOne(ctx, playerId, new ConditionLedger(ctx), token, action.name, action.swallow, target);
    return [entry(ctx, playerId, token, action.name, target, done.notes, {}), ...useOps, ...done.ops];
  }
  const boost = action.boost;
  if (!boost) return [];
  checkTarget(ctx, token, target, boost, action.name);
  const useOps = spendMonsterUse(ctx, token, action.id);
  const notes: string[] = [];
  const ops: PatchOp[] = [];
  const extra: ActionVitals = {};

  if (boost.tempHp !== undefined) {
    const roll = rollDice(boost.tempHp, ctx.deps.rng);
    const amount = Math.max(0, roll.total);
    extra.tempHp = { dice: boost.tempHp, rolls: roll.rolls, total: amount, ...recordedDiceTerms(roll.expression, roll.rolls) };
    ops.push(...gainTemp(ctx, playerId, target, amount, notes));
  }
  if (boost.effects && boost.until) ops.push(...lasting(ctx, token, target, `${action.name} (${token.name})`, boost.effects, boost.until, notes));
  if (boost.conditions) {
    const imposed = imposeConditions(ctx, playerId, new ConditionLedger(ctx), target, boost.conditions, { by: token.id }, `${action.name} (${token.name})`);
    ops.push(...imposed.ops);
    notes.push(...imposed.notes);
  }
  if (boost.selfHeal !== undefined) {
    const healed = heal(ctx, token, boost.selfHeal, notes);
    ops.push(...healed.ops);
    extra.healed = healed.amount;
    if (healed.roll) extra.healingRoll = healed.roll;
  }
  if (boost.note !== undefined) notes.push(boost.note);
  const done = [entry(ctx, playerId, token, action.name, target.id !== token.id ? target : undefined, notes, extra), ...useOps, ...ops];
  const then = boost.then ? creature?.actions.find((a) => a.id === boost.then?.actionId) : undefined;
  if (!then || (then.kind !== 'attack' && then.kind !== 'save')) return done;
  // A ação seguinte contra o alvo (Rampage, Consume Memories), depois do efeito.
  return ctx.inSequence(done, [
    then.kind === 'attack'
      ? () => makeAttack(ctx, playerId, role, { attacker: { tokenId: token.id, actionId: then.id }, targetTokenId: target.id, visibility: 'public' })
      : () => forceSave(ctx, playerId, role, { source: { tokenId: token.id, actionId: then.id }, targetTokenIds: [target.id], visibility: 'public' }),
  ]);
}

/** O alvo do efeito: o próprio monstro, outra criatura, ou um dos dois; a até `range` ft (sem o mapa, vale). */
function checkTarget(ctx: SessionContext, token: Token, target: Token, boost: MonsterBoost, name: string): void {
  if (boost.target === 'self' && target.id !== token.id) throw violation(`${name}: só em ${token.name}`);
  if (boost.target === 'other' && target.id === token.id) throw violation(`${name}: escolha outra criatura`);
  if (target.id === token.id || boost.range === undefined) return;
  const distance = ctx.distanceBetween(token, target);
  if (distance !== undefined && distance > boost.range) throw violation(`${name}: ${target.name} está a mais de ${boost.range} ft de ${token.name}`);
}

/** PV temporários no alvo (personagem ou token); o Swarm não ganha. */
function gainTemp(ctx: SessionContext, playerId: string, target: Token, amount: number, notes: string[]): PatchOp[] {
  if (target.characterId !== null) {
    const character = ctx.current.characters[target.characterId];
    const sheet = character ? ctx.deps.characterSheet(character) : undefined;
    if (!character || !sheet) {
      notes.push(`${amount} PV temporários: o personagem ainda não tem ficha`);
      return [];
    }
    notes.push(`${target.name}: ${amount} PV temporários`);
    return changeCharacterHp(ctx, playerId, character, sheet, { kind: 'temp', amount }).ops;
  }
  const blocked = healingBlocked(ctx, target);
  if (blocked !== undefined) {
    notes.push(`${blocked}: não ganha PV temporários`);
    return [];
  }
  if (!target.hp) {
    notes.push(`${amount} PV temporários: ${target.name} não tem PV (o mestre aplica)`);
    return [];
  }
  const result = applyHitPointChange(target.hp.max, target.hp, { kind: 'temp', amount });
  notes.push(`${target.name}: ${amount} PV temporários`);
  return [{ op: 'replace', path: toPointer('tokens', target.id, 'hp'), value: { max: target.hp.max, ...result.state } }];
}

/** Os efeitos no alvo até o início ou o fim do próximo turno do monstro; precisa dele no combate. */
function lasting(ctx: SessionContext, token: Token, target: Token, name: string, effects: SessionAdjustment['effects'], until: 'turn_start' | 'turn_end', notes: string[]): PatchOp[] {
  if (!ctx.current.combat?.combatants.some((c) => c.tokenId === token.id)) {
    notes.push(`Sem ${token.name} no combate: o bônus fica com o mestre`);
    return [];
  }
  const adjustment: SessionAdjustment = { id: ctx.deps.newId(), name: name.slice(0, 100), effects, until: untilNextTurn(ctx, until, token.id) };
  notes.push(`${target.name}: até ${until === 'turn_start' ? 'o início' : 'o fim'} do próximo turno de ${token.name}`);
  const character = target.characterId !== null ? ctx.current.characters[target.characterId] : undefined;
  if (character) return [{ op: 'replace', path: toPointer('characters', character.id, 'adjustments'), value: [...character.adjustments, adjustment].slice(-MAX_ADJUSTMENTS) }];
  return [{ op: 'replace', path: toPointer('tokens', target.id, 'spellEffects'), value: [...target.spellEffects, adjustment].slice(-MAX_ADJUSTMENTS) }];
}

type ActionVitals = Pick<Extract<ChatEntry, { kind: 'monster_action' }>, 'tempHp' | 'healed' | 'healingRoll'>;

/** A cura do próprio monstro (Psychic Drain). */
function heal(ctx: SessionContext, token: Token, dice: string, notes: string[]): { ops: PatchOp[]; amount: number; roll?: NonNullable<ActionVitals['healingRoll']> } {
  const blocked = healingBlocked(ctx, token);
  if (blocked !== undefined || !token.hp) {
    notes.push(blocked !== undefined ? `${blocked}: não recupera PV` : `${token.name} não tem PV (o mestre aplica a cura)`);
    return { ops: [], amount: 0 };
  }
  const roll = rollDice(dice, ctx.deps.rng);
  const result = applyHitPointChange(token.hp.max, token.hp, { kind: 'healing', amount: Math.max(0, roll.total) });
  const hp = { max: token.hp.max, ...result.state };
  notes.push(`${token.name}: +${result.hpChange} PV (${dice})`);
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: hp }];
  if (token.dead && currentHitPoints(hp.max, hp) > 0) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: false });
  return {
    ops,
    amount: result.hpChange,
    ...(roll.rolls.length > 0 && roll.rolls.length <= 200 ? { roll: { rolls: roll.rolls, total: roll.total, ...recordedDiceTerms(roll.expression, roll.rolls) } } : {}),
  };
}

function entry(
  ctx: SessionContext,
  playerId: string,
  token: Token,
  actionName: string,
  target: Token | undefined,
  notes: readonly string[],
  extra: ActionVitals,
): PatchOp {
  return ctx.appendChat({
    kind: 'monster_action',
    ...ctx.entryBase(playerId),
    tokenId: token.id,
    monsterName: token.name,
    actionName: actionName.slice(0, 100),
    ...(target ? { target: { tokenId: target.id, name: target.name } } : {}),
    ...(extra.tempHp ? { tempHp: extra.tempHp } : {}),
    ...(extra.healed !== undefined ? { healed: extra.healed } : {}),
    ...(extra.healingRoll ? { healingRoll: extra.healingRoll } : {}),
    notes: notes.map((n) => n.slice(0, 200)).slice(0, 50),
  });
}
