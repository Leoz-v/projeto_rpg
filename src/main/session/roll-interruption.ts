import { attackedConditions, applyDamage } from 'rules-engine';
import type { Spell } from 'rules-engine/schemas';
import { MAX_COMBATANTS, toPointer, type ChatEntry, type IntentData, type PatchOp, type Role, type SessionCharacter, type TimedEffect, type Token } from '../../shared/protocol';
import { rollWindow, sheetToken } from '../../shared/roll-interruption';
import { targetOf, withDefenseAgainst } from './attacks';
import { timedEffectEntry } from './combat';
import { type SessionContext, violation } from './context';
import { proposalOp } from './proposals';
import { alreadyChanged, changeSave, recheckAttack } from './roll-reactions';
import { reactionSourceVisible, redactEntry } from './visibility';

const unavailable = (): never => { throw violation('Esta rolagem não está disponível para a reação'); };

function visible(ctx: SessionContext, caster: Token, id: string): Token {
  const token = ctx.current.tokens[id];
  if (!token || (token.characterId === null && token.monsterId === null) ||
      !ctx.current.combat?.combatants.some(c => c.tokenId === id) ||
      (ctx.distanceBetween(caster, token) ?? Infinity) > 60 ||
      !reactionSourceVisible(ctx.current, caster, token, ctx.vision)) return unavailable();
  return token;
}

/** Em grupos simples de um crítico, os dados da segunda metade são os
 * dados extras. Mantenha a primeira metade e o bônus fixo. Grupos especiais
 * podem conter dano exclusivo do crítico ou de um 20 natural. */
function reviseCritical(ctx: SessionContext, entry: Extract<ChatEntry, { kind: 'attack_roll' }>, defender: Token,
  ops: PatchOp[], notes: string[]): void {
  const damage = entry.damage;
  if (!damage) return;
  ops.push({ op: 'remove', path: toPointer('proposals', damage.proposalId) });
  const instances = damage.groups.flatMap((g, index) => {
    const match = /^(\d+)d(\d+)([+-]\d+)?$/.exec(g.dice);
    if (g.source || !match || Number(match[1]) !== g.rolls.length || g.rolls.length % 2 !== 0 ||
        g.rolls.some(d => d.sides !== Number(match[2]) || d.custom || d.fixed)) return [];
    const fixed = Number(match[3] ?? 0);
    if (g.total !== fixed + g.rolls.reduce((sum, d) => sum + d.value, 0)) return [];
    const normal = g.rolls.slice(0, g.rolls.length / 2).reduce((sum, d) => sum + d.value, fixed);
    return [{ type: g.type, amount: Math.max(0, normal + (index === 0 ? damage.bonus : 0)) }];
  });
  if (instances.length !== damage.groups.length || damage.penaltyRolls || damage.discardedWeaponRoll ||
      alreadyChanged(ctx, entry.id, 'damage', undefined)) {
    notes.push('Crítico revisto. O mestre confere os dados especiais e rola o dano sem a proposta antiga.');
    return;
  }
  const { defenses } = withDefenseAgainst(ctx, defender, targetOf(ctx, defender), entry.range, !entry.spellOf);
  const reduced = applyDamage(defenses, instances, ctx.deps.rng);
  ops.push(proposalOp(damage.proposalId, entry.id, defender, reduced));
  notes.push('Acerto sem crítico · dano revisto para ' + reduced.total);
}

function grant(ctx: SessionContext, playerId: string, caster: Token, recipient: Token): PatchOp[] {
  const combat = ctx.combat();
  const turn = combat.combatants[combat.turn];
  if (!turn) return unavailable();
  const effect: TimedEffect = {
    kind: 'roll_advantage', id: ctx.deps.newId(), sourceTokenId: caster.id, targetTokenId: recipient.id,
    until: { at: 'turn_start', tokenId: turn.tokenId, round: combat.round + 10 },
  };
  return [
    ctx.replaceCombat({ ...combat, effects: [...combat.effects, effect] }),
    ctx.appendChat(timedEffectEntry(ctx, playerId, 'started', effect)),
  ];
}

/** O cliente indica o evento. Só o mestre pode declarar a CD de um teste avulso. */
export function prepareRollInterruption(ctx: SessionContext, playerId: string, role: Role, character: SessionCharacter,
  spell: Spell, data: IntentData<'spell.cast'>): (() => PatchOp[]) | undefined {
  const request = data.interruptRoll;
  if (spell.reaction?.kind !== 'successful_roll_interrupt') {
    if (request) throw violation('Esta magia não interrompe rolagens');
    return;
  }
  if (!request || data.trigger || data.counter || data.intercept || data.effects || data.metamagic || data.overchannel || data.using === 'ritual') {
    throw violation('Escolha um sucesso no chat para interromper');
  }
  const { entryId, targetTokenId, beneficiaryId, checkDc } = request;
  const entry = ctx.current.chat.find(e => e.id === entryId);
  const caster = sheetToken(ctx.current, character.id);
  if (!caster || !entry || (entry.kind !== 'attack_roll' && entry.kind !== 'save_roll' &&
      entry.kind !== 'd20_roll' && entry.kind !== 'npc_d20_roll') ||
      redactEntry(entry, { role, playerId }, ctx.current.tokens).kind === 'hidden_roll' ||
      alreadyChanged(ctx, entryId, 'roll', targetTokenId)) return unavailable();
  const result = rollWindow(ctx.current, entry, targetTokenId);
  if (!result) return unavailable();
  const actor = visible(ctx, caster, result.actorId);
  if (entry.kind === 'd20_roll' || entry.kind === 'npc_d20_roll') {
    if (role !== 'gm' || checkDc === undefined || result.total < checkDc) return unavailable();
  } else if (checkDc !== undefined) return unavailable();
  const recipient = beneficiaryId && visible(ctx, caster, beneficiaryId);
  const combat = ctx.combat();
  if (recipient && (recipient.id === actor.id || combat.effects.length >= MAX_COMBATANTS * 4 ||
      combat.effects.some(e => e.kind === 'roll_advantage' && e.targetTokenId === recipient.id))) {
    throw violation('Escolha outra criatura sem Vantagem transferida');
  }
  const name = spell.name.slice(0, 100);
  return () => {
    const die = ctx.deps.rng.roll(20);
    const natural = Math.min(result.natural, die);
    const value = natural - result.natural;
    const after = result.total + value;
    const notes = ['Mantém o menor d20 entre ' + result.natural + ' e ' + die + ' (' + natural + ')'];
    const ops: PatchOp[] = [];
    let target: Extract<ChatEntry, { kind: 'roll_reaction' }>['target'];
    if (entry.kind === 'attack_roll' && value === 0) {
      notes.push('O ataque continua acertando');
    } else if (entry.kind === 'attack_roll') {
      const defender = ctx.token(entry.targetTokenId);
      const { ac } = withDefenseAgainst(ctx, defender, targetOf(ctx, defender), entry.range, !entry.spellOf);
      const attack = recheckAttack(ctx, { ...entry, natural }, after, ac);
      notes.push(...attack.notes);
      ops.push(...attack.ops);
      const automatic = attackedConditions(ctx.conditionsOf(defender).conditions, ctx.distanceBetween(actor, defender)).autoCritical;
      if (attack.hits && entry.critical && natural < result.natural && !automatic.length && entry.damage) {
        reviseCritical(ctx, entry, defender, ops, notes);
      }
    } else if (entry.kind === 'save_roll') {
      const changed = changeSave(ctx, playerId, entry, targetTokenId, { name, apply: 'subtract', advantage: false }, undefined, value);
      target = changed.target;
      notes.push(...changed.notes);
      ops.push(...changed.ops);
    } else if (checkDc !== undefined) {
      notes.push('CD ' + checkDc + (after >= checkDc ? ' · continua passando' : ' · agora falha'));
    }
    if (recipient) notes.push('Vantagem transferida para ' + recipient.name);
    const log = ctx.appendChat({
      kind: 'roll_reaction', ...ctx.entryBase(playerId), entryOf: entry.id, part: 'roll', visibility: entry.visibility,
      characterId: character.id, characterName: character.name, featureName: name, dice: '1d20', rolled: [die],
      reroll: { mode: 'normal', natural }, value, before: result.total, after, ...(target ? { target } : {}),
      notes: notes.map(n => n.slice(0, 200)).slice(0, 50),
    });
    return ctx.inSequence([log, ...ops], recipient ? [() => grant(ctx, playerId, caster, recipient)] : []);
  };
}
