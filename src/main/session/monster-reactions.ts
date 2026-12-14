import { type Action, type MonsterReaction, spellcastingOf } from 'rules-engine';
import { type ChatEntry, type IntentData, MAX_ADJUSTMENTS, type PatchOp, type Role, type SessionAdjustment, type Token, toPointer, type Visibility } from '../../shared/protocol';
import { forceSave, makeAttack, targetOf } from './attacks';
import { untilNextTurn } from './conditions';
import { type SessionContext, notAllowed, violation } from './context';
import { spendMonsterUse } from './monsters';
import { alreadyChanged, changeSave, recheckAttack } from './roll-reactions';
import { counterSave, counterTarget } from './counterspell';

/**
 * Reações dos monstros (nota 0095), usadas depois, pelo botão na entrada do
 * chat (como a Cutting Words): CA a mais contra um ataque que acertou (Parry,
 * Shield, Protection, Whirlwind of Sand), que pode virar erro e tirar a
 * proposta de dano; a ação seguinte contra quem atacou (Riposte, Reflexive
 * Antennae); ou a soma num teste ou numa salvaguarda (Burst of Ingenuity).
 * Uma Reação por rodada no combate. Funções do executor da sessão
 * (`HostSession`), sobre o `SessionContext`.
 */

type AttackEntry = Extract<ChatEntry, { kind: 'attack_roll' }>;

interface Reacted {
  target?: { tokenId: string; name: string };
  hit?: { before: boolean; after: boolean };
  ops: PatchOp[];
  notes: string[];
  /** A ação seguinte, depois de a reação valer (Riposte). */
  then?: () => PatchOp[];
}

export function monsterReact(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'monster.react'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
  const creature = ctx.blockOf(token);
  const action = creature?.actions.find((a) => a.id === data.actionId);
  if (action?.kind !== 'text' || !action.reaction) throw violation('Reação não encontrada no bloco do monstro');
  if (token.dead) throw violation(`${token.name} está morto`);
  if (ctx.conditionsOf(token).conditions.has('incapacitated')) throw violation(`${token.name} está Incapacitado: sem Reação`);
  const combat = ctx.current.combat;
  const fighting = combat?.combatants.some((c) => c.tokenId === token.id) ? combat : undefined;
  if (fighting?.usedReactions?.some((r) => r.tokenId === token.id)) throw violation(`${token.name} já usou a Reação: ela volta no início do próximo turno`);
  const entry = ctx.current.chat.find((e) => e.id === data.entryId);
  if (!entry) throw violation('A rolagem não está mais no chat');
  const { reaction } = action;
  const reacted =
    entry.kind === 'spell_cast'
      ? onCast(ctx, playerId, token, action.name, reaction, entry)
      : reaction.trigger === 'roll'
        ? onRoll(ctx, playerId, token, action.name, reaction, entry, data.targetTokenId)
        : onAttack(ctx, playerId, role, token, action.name, reaction, entry);
  const useOps = spendMonsterUse(ctx, token, action.id);
  const notes = [...reacted.notes, ...(reaction.note !== undefined && entry.kind !== 'spell_cast' ? [reaction.note] : []), ...(fighting ? [] : ['Fora do combate: confiram se a Reação já foi usada nesta rodada'])];
  const ops: PatchOp[] = [
    ctx.appendChat({
      kind: 'monster_reaction',
      ...ctx.entryBase(playerId),
      entryOf: entry.id,
      tokenId: token.id,
      monsterName: token.name,
      actionName: action.name.slice(0, 100),
      visibility: 'visibility' in entry ? entry.visibility : 'public',
      ...(reacted.target ? { target: reacted.target } : {}),
      ...(reacted.hit ? { hit: reacted.hit } : {}),
      notes: notes.map((n) => n.slice(0, 200)).slice(0, 50),
    }),
    ...useOps,
    ...reacted.ops,
  ];
  if (fighting) ops.push(ctx.replaceCombat({ ...fighting, usedReactions: [...(fighting.usedReactions ?? []), { tokenId: token.id, round: fighting.round }] }));
  return reacted.then ? ctx.inSequence(ops, [reacted.then]) : ops;
}

/**
 * O Counterspell da Protective Magic (nota 0138) contra uma magia conjurada,
 * com a CD do Spellcasting do bloco: a salvaguarda vem depois da reação.
 */
function onCast(ctx: SessionContext, playerId: string, token: Token, name: string, reaction: MonsterReaction, entry: Extract<ChatEntry, { kind: 'spell_cast' }>): Reacted {
  if (!reaction.counterspell) throw violation(`${name} não anula magias`);
  const creature = ctx.blockOf(token);
  const casting = creature ? spellcastingOf(creature) : undefined;
  if (!casting) throw violation(`${token.name} não tem Spellcasting para a CD do Counterspell`);
  const target = counterTarget(ctx, entry.id, { token });
  return {
    notes: [`Counterspell contra ${entry.spellName} (${entry.characterName})`.slice(0, 200), ...target.notes],
    ops: [],
    then: () => counterSave(ctx, playerId, target, token.name, casting.saveDc),
  };
}

/** CA a mais contra um ataque que acertou o monstro (ou quem ele protege), e a ação seguinte contra quem atacou. */
function onAttack(ctx: SessionContext, playerId: string, role: Role, token: Token, name: string, reaction: MonsterReaction, entry: ChatEntry): Reacted {
  if (entry.kind !== 'attack_roll') throw violation(`${name} vale num ataque`);
  if (!entry.hit) throw violation('Só depois de um acerto');
  if (alreadyChanged(ctx, entry.id, 'roll', undefined)) throw violation('Esta rolagem já foi mudada');
  const target = ctx.current.tokens[entry.targetTokenId];
  if (!target) throw violation('O alvo não está mais no mapa');
  const notes: string[] = [];
  if (reaction.trigger === 'ally_hit') {
    if (target.id === token.id) throw violation(`${name} protege outra criatura`);
    const distance = ctx.distanceBetween(token, target);
    const range = reaction.range ?? 5;
    if (distance === undefined) notes.push(`Confiram: ${target.name} a até ${range} ft de ${token.name}`);
    else if (distance > range) throw violation(`${name}: ${target.name} está a mais de ${range} ft de ${token.name}`);
  } else {
    if (target.id !== token.id) throw violation(`${name}: só quando ${token.name} é atingido`);
    if (reaction.trigger === 'melee_hit') {
      if (entry.range === 'ranged') throw violation(`${name}: só contra ataque corpo a corpo`);
      if (entry.range === undefined) notes.push('Confiram: só contra ataque corpo a corpo');
    }
  }

  const ops: PatchOp[] = [];
  let hits = true;
  if (reaction.acBonus !== undefined) {
    const ac = targetOf(ctx, target).ac;
    const recheck = recheckAttack(ctx, entry, entry.total, ac + reaction.acBonus);
    hits = recheck.hits;
    ops.push(...recheck.ops);
    notes.push(`CA ${ac} → ${ac + reaction.acBonus}`, ...recheck.notes);
    if (reaction.untilNextTurn) ops.push(...lastingAc(ctx, token, target, name, reaction.acBonus, notes));
  }
  const then = reaction.then;
  const follow = then && (!then.onlyOnMiss || !hits) ? nextAction(ctx, playerId, role, token, then.actionId, entry, notes) : undefined;
  if (then?.onlyOnMiss && hits) notes.push('O ataque seguinte só se o ataque errar');
  return {
    ...(target.id !== token.id ? { target: { tokenId: target.id, name: target.name } } : {}),
    ...(reaction.acBonus !== undefined ? { hit: { before: true, after: hits } } : {}),
    ops,
    notes,
    ...(follow ? { then: follow } : {}),
  };
}

/** A CA a mais até o início do próximo turno do monstro (Shield, Protection), num efeito no alvo; precisa do combate. */
function lastingAc(ctx: SessionContext, token: Token, target: Token, name: string, bonus: number, notes: string[]): PatchOp[] {
  if (!ctx.current.combat?.combatants.some((c) => c.tokenId === token.id)) {
    notes.push(`Sem ${token.name} no combate: a CA a mais nos próximos ataques fica com o mestre`);
    return [];
  }
  const adjustment: SessionAdjustment = {
    id: ctx.deps.newId(),
    name: `${name} (${token.name})`.slice(0, 100),
    effects: [{ type: 'flat_bonus', target: 'ac', value: bonus }],
    until: untilNextTurn(ctx, 'turn_start', token.id),
  };
  notes.push(`+${bonus} na CA de ${target.name} até o início do próximo turno de ${token.name}`);
  const character = target.characterId !== null ? ctx.current.characters[target.characterId] : undefined;
  if (character) return [{ op: 'replace', path: toPointer('characters', character.id, 'adjustments'), value: [...character.adjustments, adjustment].slice(-MAX_ADJUSTMENTS) }];
  return [{ op: 'replace', path: toPointer('tokens', target.id, 'spellEffects'), value: [...target.spellEffects, adjustment].slice(-MAX_ADJUSTMENTS) }];
}

/** A ação do bloco contra quem atacou (Riposte, Reflexive Antennae): sem o token dele no mapa, fica com o mestre. */
function nextAction(ctx: SessionContext, playerId: string, role: Role, token: Token, actionId: string, entry: AttackEntry, notes: string[]): (() => PatchOp[]) | undefined {
  const creature = ctx.blockOf(token);
  const action: Action | undefined = creature?.actions.find((a) => a.id === actionId);
  const attacker = entry.attackerTokenId !== undefined ? ctx.current.tokens[entry.attackerTokenId] : undefined;
  if (!action || (action.kind !== 'attack' && action.kind !== 'save')) {
    notes.push('A ação seguinte fica com o mestre');
    return undefined;
  }
  if (!attacker) {
    notes.push(`${action.name}: sem o token de quem atacou, o mestre usa`);
    return undefined;
  }
  notes.push(`${action.name} contra ${attacker.name}`);
  const visibility: Visibility = entry.visibility;
  return action.kind === 'attack'
    ? () => makeAttack(ctx, playerId, role, { attacker: { tokenId: token.id, actionId }, targetTokenId: attacker.id, visibility })
    : () => forceSave(ctx, playerId, role, { source: { tokenId: token.id, actionId }, targetTokenIds: [attacker.id], visibility });
}

/** A soma num teste ou numa salvaguarda dele ou de quem está a até `range` ft (Burst of Ingenuity). */
function onRoll(ctx: SessionContext, playerId: string, token: Token, name: string, reaction: MonsterReaction, entry: ChatEntry, targetTokenId: string | undefined): Reacted {
  const bonus = reaction.rollBonus ?? 0;
  const near = (roller: Token, notes: string[]): void => {
    if (roller.id === token.id) return;
    const range = reaction.range ?? 0;
    const distance = ctx.distanceBetween(token, roller);
    if (distance === undefined) notes.push(`Confiram: ${roller.name} a até ${range} ft de ${token.name}`);
    else if (distance > range) throw violation(`${name}: ${roller.name} está a mais de ${range} ft de ${token.name}`);
  };
  if (entry.kind === 'save_roll') {
    if (targetTokenId === undefined) throw violation('Escolha o alvo da salvaguarda');
    if (alreadyChanged(ctx, entry.id, 'roll', targetTokenId)) throw violation('Esta rolagem já foi mudada');
    const roller = ctx.token(targetTokenId);
    const notes: string[] = [];
    near(roller, notes);
    const changed = changeSave(ctx, playerId, entry, targetTokenId, { name, apply: 'choose', advantage: false }, 'bonus', bonus);
    return { target: { tokenId: roller.id, name: roller.name }, ops: changed.ops, notes: [...notes, `+${bonus}: ${changed.before} → ${changed.after}`, ...changed.notes] };
  }
  if (entry.kind === 'd20_roll' && (entry.target.kind === 'ability' || entry.target.kind === 'skill' || entry.target.kind === 'tool' || entry.target.kind === 'save')) {
    if (alreadyChanged(ctx, entry.id, 'roll', undefined)) throw violation('Esta rolagem já foi mudada');
    const roller = Object.values(ctx.current.tokens).find((t) => t.characterId === entry.characterId && t.mapId === token.mapId);
    const notes: string[] = [];
    if (roller) near(roller, notes);
    else notes.push(`Confiram: ${entry.characterName} a até ${reaction.range ?? 0} ft de ${token.name}`);
    notes.push(`+${bonus}: ${entry.total} → ${entry.total + bonus}`, 'A mesa julga o resultado');
    return { ...(roller ? { target: { tokenId: roller.id, name: roller.name } } : {}), ops: [], notes };
  }
  throw violation(`${name} vale num teste ou numa salvaguarda`);
}
