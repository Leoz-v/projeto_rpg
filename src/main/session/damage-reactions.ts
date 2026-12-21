import { recordedDiceTerms } from './damage-playback';
import { applyDamage, applyDamageReaction, UNDERWATER_RESISTANCE, availableUses, type DamageReactionResult, damageNotes, damageReactionProblem, type Defenses, effectiveConditions, rollActionDamage, type SheetDamageReaction } from 'rules-engine';
import { type Combat, type IntentData, type PatchOp, type Role, type TimedEffect, type Token, toPointer } from '../../shared/protocol';
import { makeAttack, proposalOf, targetOf } from './attacks';
import { worthProposing } from './monster-damage';
import { proposalOp } from './proposals';
import { timedEffectEntry } from './combat';
import { type SessionContext, violation } from './context';
import { changeResource } from './resources';
import { withAreaWards } from './area-wards';
import { inCombat } from './vitality';

/**
 * Reações ao sofrer dano (nota 0088): o dono do personagem alvo ou o mestre
 * usa uma reação da ficha numa proposta de dano, antes de o mestre aplicar.
 * Uma por proposta; no combate, uma Reação por rodada, que volta no início do
 * próximo turno do personagem. Funções do executor da sessão (`HostSession`).
 */

const withoutChat = (ops: PatchOp[]): PatchOp[] => ops.filter((op) => !op.path.startsWith('/chat/'));

export function reactToDamage(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'damage.react'>): PatchOp[] {
  const proposal = proposalOf(ctx, data.proposalId);
  const token = ctx.current.tokens[proposal.targetTokenId];
  if (!token) throw violation('O alvo não está mais no mapa');
  if (token.characterId === null) throw violation('Só personagens usam reações ao dano');
  const { character, sheet } = ctx.sheetOf(playerId, role, token.characterId);
  if (proposal.reaction) throw violation(`Esta proposta já teve uma reação (${proposal.reaction.name})`);
  const reaction = sheet.damageReactions.find((r) => r.id === data.reactionId);
  if (!reaction) throw violation('Esta reação não está na ficha');
  if (character.deathSaves.dead) throw violation(`${character.name} está morto`);
  if (effectiveConditions(character.conditions.active.map((c) => c.condition)).has('incapacitated')) throw violation(`${character.name} está Incapacitado: sem Reação`);
  const source = ctx.current.chat.find((e) => e.id === proposal.entryId);
  const attackHit = source?.kind === 'attack_roll' && source.hit;
  // O alcance do ataque e se foi com arma (o de magia tem `spellOf`; nota 0117).
  const attack = source?.kind === 'attack_roll' ? { attackRange: source.range, weaponAttack: source.spellOf === undefined } : {};
  const problem = damageReactionProblem(reaction, { attackHit, parts: proposal.parts, amount: proposal.amount, ...attack });
  if (problem) throw violation(problem);
  if (data.damageType !== undefined && reaction.reduce?.kind !== 'resistance') throw violation(`${reaction.name} não escolhe tipo de dano`);
  if (data.instanceId !== undefined && reaction.strikeBack?.kind !== 'attack') throw violation(`${reaction.name} não ataca`);
  // Revidar: quem causou o dano, ao alcance (Retaliation, Storm's Thunder; nota 0106).
  const striker = reaction.strikeBack ? strikerOf(ctx, reaction, source, token) : undefined;
  if (reaction.strikeBack?.kind === 'attack' && data.instanceId === undefined) throw violation(`${reaction.name}: escolha a arma do ataque`);

  // Uma Reação por rodada, controlada só no combate.
  const combat = ctx.current.combat;
  const fighting = combat !== null && inCombat(ctx, character.id) ? combat : undefined;
  if (fighting?.usedReactions?.some((r) => r.characterId === character.id)) {
    throw violation(`${character.name} já usou a Reação: ela volta no início do próximo turno`);
  }

  const ops: PatchOp[] = [];
  const notes: string[] = [];
  if (reaction.resourceId !== undefined) {
    const resource = sheet.resources.find((r) => r.id === reaction.resourceId);
    if (!resource) throw violation(`${reaction.name}: o recurso não está na ficha`);
    const left = availableUses(resource.max, character.resourcesSpent, resource.id);
    if (left < 1) throw violation(`${reaction.name}: sem usos de ${resource.name}`);
    ops.push(...withoutChat(changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId: character.id, resourceId: resource.id, amount: 1 } })));
    notes.push(`${resource.name}: ${left - 1}/${resource.max}`);
  }

  let result: DamageReactionResult = { before: proposal.amount, after: proposal.amount, notes: [] };
  if (reaction.reduce) {
    try {
      result = applyDamageReaction(proposal.amount, proposal.parts, reaction.reduce, ctx.deps.rng, data.damageType);
    } catch (error) {
      throw violation(error instanceof Error ? error.message : String(error));
    }
  }
  notes.unshift(...result.notes);
  if (reaction.note !== undefined) notes.push(reaction.note);
  if (!fighting) notes.push('Fora do combate: confiram se a Reação já foi usada nesta rodada');

  ops.push({ op: 'replace', path: toPointer('proposals', proposal.id), value: { ...proposal, amount: result.after, reaction: { characterId: character.id, name: reaction.name.slice(0, 100) } } });
  if (fighting) ops.push(...reactionInCombat(ctx, playerId, fighting, character.id, token, result));
  else if (result.damageType !== undefined) notes.push('A Resistência vale até o fim do turno: o mestre a aplica nos outros danos do tipo');
  const base = ctx.entryBase(playerId);
  if (striker) notes.push(...striker.notes);
  const back = reaction.strikeBack;
  // O revide entra depois da reação: o dano rolado em quem atacou, ou o ataque com a arma escolhida.
  const strike: PatchOp[] = striker && back?.kind === 'damage' ? strikeDamage(ctx, playerId, { entryId: base.id, name: reaction.name, characterName: character.name, target: striker.token, dice: back.dice, type: back.damageType }) : [];
  const instanceId = data.instanceId;
  if (striker && back?.kind === 'attack' && instanceId !== undefined && sheet.attacks.find((a) => a.instanceId === instanceId)?.kind !== 'melee') {
    throw violation(`${reaction.name}: um ataque corpo a corpo com arma equipada ou o Ataque Desarmado`);
  }
  const done: PatchOp[] = [
    ctx.appendChat({
      kind: 'damage_reaction',
      ...base,
      proposalId: proposal.id,
      characterId: character.id,
      characterName: character.name,
      targetTokenId: token.id,
      reactionName: reaction.name.slice(0, 100),
      before: result.before,
      after: result.after,
      ...(result.roll ? { roll: { dice: result.roll.expression, values: result.roll.rolls.map((r) => r.value), total: result.roll.total, ...recordedDiceTerms(result.roll.expression, result.roll.rolls) } } : {}),
      ...(result.damageType !== undefined ? { damageType: result.damageType } : {}),
      notes: notes.slice(0, 50),
    }),
    ...ops,
    ...strike,
  ];
  // O ataque do revide roda depois, a partir do estado com a Reação gasta (Retaliation).
  if (!striker || back?.kind !== 'attack' || instanceId === undefined) return done;
  const target = striker.token.id;
  return ctx.inSequence(done, [() => makeAttack(ctx, playerId, role, { attacker: { characterId: character.id, instanceId }, targetTokenId: target, visibility: 'public', use: 'other' })]);
}

/** Quem causou o dano da proposta (o atacante do `attack_roll`), a até o alcance do revide. */
function strikerOf(ctx: SessionContext, reaction: SheetDamageReaction, source: ReturnType<SessionContext['current']['chat']['find']>, token: Token): { token: Token; notes: string[] } {
  const within = reaction.strikeBack?.within ?? 0;
  const attackerId = source?.kind === 'attack_roll' ? source.attackerTokenId : undefined;
  const attacker = attackerId !== undefined ? ctx.current.tokens[attackerId] : undefined;
  if (!attacker) throw violation(`${reaction.name}: só no dano de um ataque de uma criatura no mapa`);
  if (attacker.id === token.id) throw violation(`${reaction.name}: o dano veio de você mesmo`);
  const distance = ctx.distanceBetween(token, attacker);
  if (distance !== undefined && distance > within) throw violation(`${reaction.name}: ${attacker.name} está a ${distance} ft (até ${within} ft)`);
  return { token: attacker, notes: distance === undefined ? [`${reaction.name}: confiram se ${attacker.name} está a até ${within} ft`] : [] };
}

/** O dano do revide (Storm's Thunder), rolado em quem atacou, como proposta para o mestre. */
function strikeDamage(ctx: SessionContext, playerId: string, strike: { entryId: string; name: string; characterName: string; target: Token; dice: string; type: Parameters<typeof rollActionDamage>[0][number]['type'] }): PatchOp[] {
  const groups = rollActionDamage([{ dice: strike.dice, type: strike.type }], false, ctx.deps.rng);
  const amount = groups.reduce((sum, g) => sum + g.total, 0);
  const applied = applyDamage(targetOf(ctx, strike.target).defenses, [{ amount, type: strike.type }], ctx.deps.rng);
  const entryId = ctx.deps.newId();
  const proposalId = worthProposing(ctx, strike.target, applied) ? ctx.deps.newId() : undefined;
  return [
    ctx.appendChat({
      kind: 'spell_damage',
      id: entryId,
      at: ctx.deps.now(),
      authorId: playerId,
      spellOf: { entryId: strike.entryId, part: 0 },
      casterName: strike.characterName,
      label: strike.name.slice(0, 100),
      visibility: 'public',
      results: [{ targetTokenId: strike.target.id, targetName: strike.target.name, groups, total: applied.total, defenses: damageNotes(applied), ...(proposalId !== undefined ? { proposalId } : {}) }],
    }),
    ...(proposalId !== undefined ? [proposalOp(proposalId, entryId, strike.target, applied)] : []),
  ];
}

/** Anota a Reação usada e, com Resistência, o efeito até o fim do turno da vez. */
function reactionInCombat(ctx: SessionContext, playerId: string, combat: Combat, characterId: string, token: Token, result: DamageReactionResult): PatchOp[] {
  const ops: PatchOp[] = [];
  let effects = combat.effects;
  const turnTokenId = combat.combatants[combat.turn]?.tokenId;
  if (result.damageType !== undefined && turnTokenId !== undefined) {
    const effect: TimedEffect = {
      id: ctx.deps.newId(),
      kind: 'resistance',
      sourceTokenId: token.id,
      targetTokenId: token.id,
      until: { at: 'turn_end', tokenId: turnTokenId, round: combat.round },
      damageType: result.damageType,
    };
    effects = [...effects, effect];
    ops.push(ctx.appendChat(timedEffectEntry(ctx, playerId, 'started', effect)));
  }
  ops.push(ctx.replaceCombat({ ...combat, effects, usedReactions: [...(combat.usedReactions ?? []), { characterId, round: combat.round }] }));
  return ops;
}

/** O personagem do token, ou o monstro (nota 0095), volta a ter a Reação no início do próprio turno. */
export function regainReaction(ctx: SessionContext, combat: Combat, tokenId: string | undefined): Pick<Combat, 'usedReactions'> {
  const characterId = tokenId !== undefined ? (ctx.current.tokens[tokenId]?.characterId ?? undefined) : undefined;
  const used = combat.usedReactions;
  if (!used || tokenId === undefined) return used ? { usedReactions: used } : {};
  return { usedReactions: used.filter((r) => r.tokenId !== tokenId && (characterId === undefined || r.characterId !== characterId)) };
}

/** As defesas com a Resistência temporária do combate (Superior Hunter's Defense), que não soma com a que já existe. */
export function withTimedResistance(ctx: SessionContext, token: Token, base: Defenses): Defenses {
  // E as áreas que protegem o token (Nature's Sanctuary; nota 0114).
  const warded = withAreaWards(ctx, token, base);
  // Debaixo d'água, tudo resiste a fogo (nota 0136).
  const defenses =
    token.underwater && !warded.resistances.some((r) => r.damageType === UNDERWATER_RESISTANCE)
      ? { ...warded, resistances: [...warded.resistances, { damageType: UNDERWATER_RESISTANCE, sources: [{ kind: 'rule' as const, id: 'underwater', name: "Debaixo d'água" }] }] }
      : warded;
  const timed = (ctx.current.combat?.effects ?? []).filter((e) => e.kind === 'resistance' && e.targetTokenId === token.id);
  const added = timed.flatMap((e) => (e.damageType !== undefined && !defenses.resistances.some((r) => r.damageType === e.damageType) ? [e.damageType] : []));
  if (added.length === 0) return defenses;
  return {
    ...defenses,
    resistances: [...defenses.resistances, ...[...new Set(added)].map((damageType) => ({ damageType, sources: [{ kind: 'rule' as const, id: 'reaction', name: 'Reação ao dano' }] }))],
  };
}
