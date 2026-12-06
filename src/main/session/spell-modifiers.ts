import { type Condition, type ConditionOrigin, conditionWard, CONDITION_NAME, type Effect, retaliationApplies, rollDice } from 'rules-engine';
import { type PatchOp, sameSpellLink, type SpellLink, type TimedEffect, type Token, toPointer, type Visibility } from '../../shared/protocol';
import { creatureTypeOf, rollSaves } from './attacks';
import { untilNextTurn } from './conditions';
import type { SessionContext } from './context';
import { ConditionLedger, imposeConditions } from './spell-effects';

/**
 * Modificadores de magia (nota 0142): o Faerie Fire tira o benefício de
 * Invisível, a Protection from Evil and Good e a Freedom of Movement barram
 * condições, a Holy Aura cega o Corruptor ou Morto-vivo que acerta o alvo, e o
 * Ray of Enfeeblement tira 1d8 do dano dos ataques e, no sucesso, dá
 * Desvantagem no próximo ataque. Funções do executor da sessão (`HostSession`),
 * sobre o `SessionContext`.
 */

/** Os efeitos de magia de um token: os ajustes do personagem dele, ou os efeitos do token. */
export function spellEffectsOf(ctx: SessionContext, token: Token): { name: string; effect: Effect }[] {
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  const list = character ? character.adjustments : token.spellEffects;
  return list.flatMap((a) => a.effects.map((effect) => ({ name: a.name, effect })));
}

/** De onde vem a condição: o tipo de quem a impõe e se é mágica (magia ou item). */
export function originOf(ctx: SessionContext, source: Token | undefined, magical: boolean): ConditionOrigin {
  return { creatureType: creatureTypeOf(ctx, source), ...(magical ? { magical: true } : {}) };
}

/** A origem de uma magia: quem conjurou, pelo vínculo do efeito. */
export function linkOrigin(ctx: SessionContext, link: SpellLink): ConditionOrigin {
  if ('characterId' in link) return { creatureType: 'humanoid', magical: true };
  return originOf(ctx, ctx.current.tokens[link.tokenId], true);
}

/** A proteção do alvo que barra a condição: a nota, ou `undefined`. */
export function wardedNote(ctx: SessionContext, target: Token, condition: Condition, origin: ConditionOrigin | undefined): string | undefined {
  if (!origin) return undefined;
  const effects = spellEffectsOf(ctx, target);
  const ward = conditionWard(
    effects.map((e) => e.effect),
    condition,
    origin,
  );
  const name = ward ? effects.find((e) => e.effect === ward)?.name : undefined;
  return name !== undefined ? `${name}: sem ${CONDITION_NAME[condition]}` : undefined;
}

/** Os efeitos de Holy Aura do alvo que valem (`yes`) ou que o Host não sabe (`unknown`) neste acerto. */
function retaliations(ctx: SessionContext, target: Token, attacker: Token | undefined, range: 'melee' | 'ranged' | undefined) {
  const attackerType = creatureTypeOf(ctx, attacker);
  return spellEffectsOf(ctx, target).flatMap(({ name, effect }) => {
    if (effect.type !== 'hit_retaliation') return [];
    const applies = retaliationApplies(effect, { range, attackerType });
    if (applies === 'no') return [];
    return [{ name, effect, known: applies === 'yes' && attacker !== undefined && effect.dc !== undefined }];
  });
}

/** O lembrete da Holy Aura quando o Host não sabe se ela vale (o alcance do ataque ou o tipo de quem atacou). */
export function retaliationNotes(ctx: SessionContext, target: Token, attacker: Token | undefined, range: 'melee' | 'ranged' | undefined): string[] {
  return retaliations(ctx, target, attacker, range)
    .filter((r) => !r.known)
    .map(({ name, effect }) => `${name}: quem acertou corpo a corpo faz a salvaguarda de ${effect.ability.toUpperCase()} ou fica ${effect.conditions.map((c) => CONDITION_NAME[c]).join(', ')} (confiram)`.slice(0, 200));
}

/**
 * Holy Aura no acerto corpo a corpo: quem atacou (um Corruptor ou Morto-vivo)
 * faz a salvaguarda contra a CD posta ao aplicar e, na falha, fica com as
 * condições até o fim do próximo turno dele.
 */
export function hitRetaliation(
  ctx: SessionContext,
  playerId: string,
  target: Token,
  attacker: Token | undefined,
  range: 'melee' | 'ranged' | undefined,
  visibility: Visibility,
): PatchOp[] {
  if (!attacker) return [];
  const ops: PatchOp[] = [];
  for (const { name, effect, known } of retaliations(ctx, target, attacker, range)) {
    if (!known || effect.dc === undefined) continue;
    const combatant = ctx.current.combat?.combatants.some((c) => c.tokenId === attacker.id) === true;
    const timing = combatant ? { until: untilNextTurn(ctx, 'turn_end', attacker.id) } : { note: 'Sem combate: o fim no próximo turno fica com o mestre' };
    const ledger = new ConditionLedger(ctx);
    const [condition] = effect.conditions;
    const saves = rollSaves(ctx, playerId, {
      actorName: target.name,
      effect: { name: name.slice(0, 100), ability: effect.ability, dc: effect.dc, damage: [], onSuccess: 'none', conditions: effect.conditions },
      targets: [attacker],
      against: { source: 'spell', ...(condition ? { condition } : {}) },
      visibility,
      impose: (token, entryId) => imposeConditions(ctx, playerId, ledger, token, effect.conditions, { ...timing, fromSave: entryId, origin: { magical: true } }, name),
    });
    ops.push(...saves.ops);
  }
  return ops;
}

/** O −1d8 do Ray of Enfeeblement no dano dos ataques de quem está sob ele: os dados e o nome. */
export function damagePenaltyOf(ctx: SessionContext, attacker: Token | undefined): { dice: string; name: string }[] {
  if (!attacker) return [];
  return spellEffectsOf(ctx, attacker).flatMap(({ name, effect }) => (effect.type === 'damage_penalty' ? [{ dice: effect.dice, name }] : []));
}

/**
 * Tira a penalidade do dano rolado: entra no bônus (o do primeiro grupo, com
 * mínimo 0) e deixa a nota com os dados.
 */
export function withDamagePenalty<R extends { bonus: number }>(
  ctx: SessionContext,
  penalties: readonly { dice: string; name: string }[],
  roll: (critical: boolean, hit: boolean, natural: number) => R,
  notes: string[],
): (critical: boolean, hit: boolean, natural: number) => R {
  if (penalties.length === 0) return roll;
  return (critical, hit, natural) => {
    const rolled = roll(critical, hit, natural);
    let total = 0;
    for (const p of penalties) {
      const value = rollDice(p.dice, ctx.deps.rng).total;
      total += value;
      notes.push(`${p.name}: −${String(value)} no dano (${p.dice})`.slice(0, 200));
    }
    return { ...rolled, bonus: rolled.bonus - total };
  };
}

/**
 * O sucesso no Ray of Enfeeblement: Desvantagem no próximo ataque do alvo até
 * o início do próximo turno de quem conjurou. Sem combate (ou quem conjurou
 * fora dele), fica a nota.
 */
export function enfeebledOnSuccess(ctx: SessionContext, caster: Token | undefined, targets: readonly Token[]): { effects: TimedEffect[]; note?: string } {
  const combat = ctx.current.combat;
  if (targets.length === 0) return { effects: [] };
  if (!combat || !caster || !combat.combatants.some((c) => c.tokenId === caster.id)) {
    return { effects: [], note: 'No sucesso: Desvantagem no próximo ataque até o início do próximo turno de quem conjurou (sem combate, fica com o mestre)' };
  }
  const until = untilNextTurn(ctx, 'turn_start', caster.id);
  return { effects: targets.map((t) => ({ id: ctx.deps.newId(), kind: 'enfeebled', sourceTokenId: caster.id, targetTokenId: t.id, until })) };
}

/**
 * Os efeitos em quem conjura (Hunter's Mark; nota 0142). Se quem conjura
 * também é alvo, entram no ajuste da mesma magia que ele já tem (a mesma
 * magia não se acumula: outro ajuste tiraria o primeiro).
 */
export function casterEffectsOps(ctx: SessionContext, caster: Token, link: SpellLink, effects: readonly Effect[], put: () => PatchOp[]): PatchOp[] {
  const character = caster.characterId !== null ? ctx.current.characters[caster.characterId] : undefined;
  const list = character ? character.adjustments : caster.spellEffects;
  const own = list.find((a) => sameSpellLink(a.spell, link));
  if (!own) return put();
  const path = character ? toPointer('characters', character.id, 'adjustments') : toPointer('tokens', caster.id, 'spellEffects');
  return [{ op: 'replace', path, value: list.map((a) => (a === own ? { ...a, effects: [...a.effects, ...effects] } : a)) }];
}
