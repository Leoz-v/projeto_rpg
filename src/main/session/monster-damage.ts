import { singleTest } from './roll-advantage';
import {
  absorbedHealing,
  applyDamage,
  applyHitPointChange,
  contactDamageOf,
  type ContactDamageTrait,
  currentHitPoints,
  d20StepNotes,
  damageNotes,
  damageTakenEffects,
  type DamagePart,
  type DamageType,
  damagePartsOf,
  splitDamage,
  type DamageResult,
  monsterTurnStartHeal,
  type NamedEffects,
  noHealingTrait,
  type PredicateContext,
  rollActionDamage,
  rollD20,
  rollDice,
  suppressedHealing,
  turnStartRolls,
  type ZeroHpSaveCheck,
  zeroHpSaveOf,
} from 'rules-engine';
import { withRecordedDamageTerms } from './damage-playback';
import { MAX_ADJUSTMENTS, MAX_SAVE_TARGETS, type ChatEntry, type PatchOp, type SessionAdjustment, type SessionState, type Token, toPointer, type Visibility } from '../../shared/protocol';
import type { SessionContext } from './context';
import { saveOf, targetOf } from './attacks';
import { untilNextTurn } from './conditions';
import { tokenDamaged } from './monster-concentration';
import { tokenBloodied, traitsOf } from './monster-traits';
import { deathBurst } from './monster-auras';
import { npcDeathDamage } from './npc-death';
import { zeroHpWard } from './protector';
import { deathWard } from './revival';
import { proposalOp } from './proposals';
import { createEnvironmentRollBudget } from './environment-rolls';

/**
 * Traços de monstro que reagem ao dano e ao turno (nota 0094): absorção,
 * Undead Fortitude, Aversion to Fire, Freeze, Swarm, Corrosive Form, Barbed
 * Hide, Regeneration e Berserk. As regras vêm do motor; aqui, as rolagens,
 * os PV e o chat. Funções do executor da sessão (`HostSession`), sobre o
 * `SessionContext`.
 */

/** O nome do marcador da cura suspensa pelo dano (Regeneration do Troll). */
const suppressedName = (trait: string): string => `${trait} (suspensa)`;

/**
 * Vale propor o dano ao mestre: maior que 0, ou absorvido pelo monstro (o
 * golem imune ao tipo cura com ele; nota 0094).
 */
export function worthProposing(ctx: SessionContext, target: Token, damage: DamageResult | { total: number; parts: readonly DamagePart[] }): boolean {
  if (damage.total > 0) return true;
  if (target.characterId !== null) return false;
  const parts = 'parts' in damage ? damage.parts : damagePartsOf(damage.instances);
  if (absorbedHealing(traitsOf(ctx, target), parts).length > 0) return true;
  // O dano zerado pela imunidade ainda dispara o Split (nota 0120).
  const creature = ctx.blockOf(target);
  return creature?.actions.some((a) => a.kind === 'text' && a.split !== undefined && splitDamage(a.split, parts)) === true;
}

/** O traço que impede a cura do token (Swarm), se houver. */
export function healingBlocked(ctx: SessionContext, token: Token): string | undefined {
  return noHealingTrait(traitsOf(ctx, token));
}

export interface MonsterDamage {
  ops: PatchOp[];
  notes: string[];
  /** PV temporários que absorveram o dano. */
  absorbed: number;
  /** Caiu a 0 PV e ficou (o Undead Fortitude pode segurar a 1). */
  droppedToZero: boolean;
  damagedAtZero: boolean;
  /** Os PV depois do dano (o Split compara com os de antes; nota 0120). */
  hp: NonNullable<Token['hp']>;
}

/**
 * O dano de uma proposta num monstro, com os traços: a absorção cura antes
 * (com o dano antes das defesas), o Undead Fortitude rola ao cair a 0 PV, e
 * o dano de um tipo põe os efeitos até o fim do próximo turno (Aversion to
 * Fire, Freeze, a Regeneration suspensa).
 */
export function damageMonster(
  ctx: SessionContext,
  playerId: string,
  token: Token & { hp: NonNullable<Token['hp']> },
  hit: { parts: readonly DamagePart[]; amount: number; critical: boolean; visibility: Visibility },
): MonsterDamage {
  const traits = traitsOf(ctx, token);
  const { max } = token.hp;
  let state = { damage: token.hp.damage, temp: token.hp.temp };
  const notes: string[] = [];
  const blocked = noHealingTrait(traits);
  for (const absorption of absorbedHealing(traits, hit.parts)) {
    if (token.npcDeathSaves && token.dead) continue;
    if (blocked !== undefined) {
      notes.push(`${blocked}: não recupera PV (${absorption.name})`);
      continue;
    }
    const healed = applyHitPointChange(max, state, { kind: 'healing', amount: absorption.amount });
    state = healed.state;
    notes.push(`${absorption.name}: +${healed.hpChange} PV`);
  }
  const result = applyHitPointChange(max, state, { kind: 'damage', amount: hit.amount });
  let hp = { ...token.hp, ...result.state };
  const saveOps: PatchOp[] = [];
  if (result.droppedToZero) {
    const check = zeroHpSaveOf(traits, { parts: hit.parts, critical: hit.critical, damage: hit.amount });
    if (check && 'blocked' in check) notes.push(check.blocked);
    else if (check) {
      const save = zeroHpSave(ctx, playerId, token, check, hit.visibility);
      saveOps.push(...save.ops);
      if (save.success) hp = { ...hp, damage: max - 1 };
    }
  }
  // Gift of the Protectors (nota 0112): caiu a 0 com a marca de quem protege, fica com 1 PV.
  const warded: PatchOp[] = [];
  // Death Ward (nota 0139) antes: a proteção do próprio token.
  const ward = result.droppedToZero && currentHitPoints(max, hp) === 0 ? deathWard(ctx, { tokenId: token.id, name: token.name, list: token.spellEffects }) : undefined;
  if (ward) {
    hp = { ...hp, damage: max - ward.hp };
    warded.push(...ward.ops(playerId));
  }
  if (result.droppedToZero && currentHitPoints(max, hp) === 0) {
    const ward = zeroHpWard(ctx, [token.id]);
    if (ward) {
      hp = { ...hp, damage: max - ward.hp };
      warded.push(...ward.ops(playerId, token.name));
    }
  }
  const current = currentHitPoints(max, hp);
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: hp }, ...warded];
  if (token.npcDeathSaves) {
    if (current === 0) ops.push(...npcDeathDamage(ctx, playerId, token, result, hit.critical));
  } else if (current === 0 && !token.dead) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: true });
  else if (current > 0 && token.dead) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: false });
  const marked = damageMarkers(ctx, token, traits, hit.parts);
  // Morreu: as explosões (Death Burst; nota 0101).
  const burst = current === 0 && !token.dead && !token.npcDeathSaves ? deathBurst(ctx, playerId, token) : [];
  return {
    ops: [...ops, ...saveOps, ...marked.ops, ...tokenDamaged(ctx, playerId, token, hp, hit.amount), ...burst],
    notes: [...notes, ...marked.notes],
    absorbed: result.absorbed,
    droppedToZero: result.droppedToZero && current === 0,
    damagedAtZero: result.damagedAtZero,
    hp,
  };
}

/** A salvaguarda do Undead Fortitude, no chat com a falha `zeroHp` (uma reação que a vire derruba ou levanta o monstro). */
function zeroHpSave(ctx: SessionContext, playerId: string, token: Token, check: Extract<ZeroHpSaveCheck, { dc: number }>, visibility: Visibility): { ops: PatchOp[]; success: boolean } {
  const { roll: save, ops } = singleTest(ctx, token, saveOf(ctx, token, check.ability, undefined));
  // A CD do registro vai até 40; acima disso, nenhum bloco do SRD salva.
  const dc = Math.min(40, check.dc);
  const roll = rollD20({ ...save.input, dc }, ctx.deps.rng);
  const success = roll.success === true;
  const entry: ChatEntry = {
    kind: 'save_roll',
    ...ctx.entryBase(playerId),
    actorName: token.name,
    label: check.name.slice(0, 100),
    ability: check.ability,
    dc,
    onSuccess: 'none',
    visibility,
    conditions: [],
    failure: { zeroHp: true },
    results: [
      {
        targetTokenId: token.id,
        targetName: token.name,
        mode: save.input.mode,
        dice: roll.dice,
        natural: roll.natural,
        modifier: save.input.modifier,
        total: roll.total,
        success,
        advantage: save.advantage,
        disadvantage: save.disadvantage,
        notes: [...(check.dc > dc ? [`CD ${check.dc} (5 + o dano)`] : []), ...d20StepNotes(roll.steps), success ? 'Fica com 1 PV' : 'Fica a 0 PV'].slice(0, 50),
        reminders: save.reminders.slice(0, 50),
      },
    ],
  };
  return { ops: [...ops, ctx.appendChat(entry)], success };
}

/**
 * A salvaguarda do Undead Fortitude virou depois (Cutting Words; nota 0091):
 * no sucesso, o monstro a 0 PV volta a 1; na falha, o de 1 PV cai a 0. Se
 * os PV já mudaram, fica com o mestre.
 */
export function zeroHpFlipped(ctx: SessionContext, token: Token, saved: boolean): { ops: PatchOp[]; notes: string[] } {
  if (!token.hp) return { ops: [], notes: [] };
  const current = currentHitPoints(token.hp.max, token.hp);
  if (current !== (saved ? 0 : 1)) return { ops: [], notes: ['Os PV já mudaram: o mestre ajusta'] };
  const hp = { ...token.hp, damage: saved ? token.hp.max - 1 : token.hp.max };
  return {
    ops: [
      { op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: hp },
      { op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: !saved && !token.npcDeathSaves },
    ],
    notes: [saved ? `${token.name} fica com 1 PV` : `${token.name} cai a 0 PV`],
  };
}

/**
 * Os efeitos do dano de um tipo até o fim do próximo turno do monstro (um
 * dano novo renova): `on_damage` e a cura suspensa, com o lembrete no
 * início do turno. Precisa do monstro no combate.
 */
function damageMarkers(ctx: SessionContext, token: Token, traits: readonly NamedEffects[], parts: readonly DamagePart[]): { ops: PatchOp[]; notes: string[] } {
  const marks: { name: string; effects: SessionAdjustment['effects'] }[] = [
    ...damageTakenEffects(traits, parts).map((e) => ({ name: e.name, effects: e.effects })),
    ...suppressedHealing(traits, parts).map((name) => ({ name: suppressedName(name), effects: [{ type: 'reminder' as const, on: 'turn_start' as const, note: 'Não funciona neste turno' }] })),
  ];
  if (marks.length === 0) return { ops: [], notes: [] };
  if (!ctx.current.combat?.combatants.some((c) => c.tokenId === token.id)) {
    return { ops: [], notes: marks.map((m) => `${m.name}: sem ${token.name} no combate, a duração fica com o mestre`) };
  }
  const until = untilNextTurn(ctx, 'turn_end', token.id);
  const names = new Set(marks.map((m) => m.name));
  const kept = token.spellEffects.filter((a) => !names.has(a.name));
  const added = marks.map((m): SessionAdjustment => ({ id: ctx.deps.newId(), name: m.name.slice(0, 100), effects: m.effects, until }));
  return {
    ops: [{ op: 'replace', path: toPointer('tokens', token.id, 'spellEffects'), value: [...kept, ...added].slice(-MAX_ADJUSTMENTS) }],
    notes: marks.map((m) => `${m.name}: até o fim do próximo turno de ${token.name}`),
  };
}

/**
 * Um ataque acertou o monstro (nota 0094): o dano de contato em quem atacou
 * (Corrosive Form), proposto ao mestre, e os lembretes. Sem saber se foi
 * corpo a corpo, ou sem o atacante no mapa, vira lembrete.
 */
export function contactOnHit(
  ctx: SessionContext,
  playerId: string,
  target: Token,
  attacker: Token | undefined,
  range: 'melee' | 'ranged' | undefined,
  of: { entryId: string; visibility: Visibility },
): { ops: PatchOp[]; reminders: string[] } {
  const traits = traitsOf(ctx, target);
  if (traits.length === 0) return { ops: [], reminders: [] };
  const reminders = contactDamageOf(traits, 'hit').flatMap((c) => (c.note !== undefined ? [c.note] : []));
  const ops: PatchOp[] = [];
  for (const contact of contactDamageOf(traits, 'melee_hit')) {
    if (contact.dice === undefined || contact.damageType === undefined) {
      if (contact.note !== undefined && range !== 'ranged') reminders.push(contact.note);
      continue;
    }
    if (range === 'ranged') continue;
    if (range === undefined || !attacker) {
      reminders.push(`${contact.name}: se o ataque foi corpo a corpo, ${contact.dice} de dano em quem atacou (o mestre aplica)`);
      continue;
    }
    ops.push(...contactDamage(ctx, playerId, target, contact, [attacker], of));
  }
  return { ops, reminders };
}

/** O dano de um traço, rolado uma vez, em cada alvo depois das defesas, com a proposta ao mestre. */
function contactDamage(ctx: SessionContext, playerId: string, source: Token, contact: ContactDamageTrait, targets: readonly Token[], of: { entryId?: string; visibility: Visibility }): PatchOp[] {
  if (contact.dice === undefined || contact.damageType === undefined) return [];
  return traitDamage(ctx, playerId, source, contact.name, [{ dice: contact.dice, type: contact.damageType }], targets, of);
}

/**
 * O dano de um traço ou ação (Corrosive Form, Barbed Hide, a digestão do
 * Swallow; notas 0094 e 0097), rolado uma vez, em cada alvo depois das
 * defesas, com a proposta ao mestre.
 */
export function traitDamage(
  ctx: SessionContext,
  playerId: string,
  source: Token,
  name: string,
  damage: readonly { dice: string; type: DamageType }[],
  targets: readonly Token[],
  of: { entryId?: string; visibility: Visibility },
): PatchOp[] {
  const [group, ...more] = rollActionDamage(damage, false, ctx.deps.rng).map(withRecordedDamageTerms);
  if (!group) return [];
  const entryId = ctx.deps.newId();
  const proposals: PatchOp[] = [];
  const results = targets.slice(0, MAX_SAVE_TARGETS).map((target) => {
    const applied = applyDamage(targetOf(ctx, target).defenses, [group, ...more].map((g) => ({ amount: g.total, type: g.type })), ctx.deps.rng);
    const proposalId = worthProposing(ctx, target, applied) ? ctx.deps.newId() : undefined;
    if (proposalId !== undefined) proposals.push(proposalOp(proposalId, entryId, target, applied));
    return { targetTokenId: target.id, targetName: target.name, total: applied.total, defenses: damageNotes(applied).slice(0, 50), ...(proposalId !== undefined ? { proposalId } : {}) };
  });
  const entry: ChatEntry = {
    kind: 'trait_damage',
    id: entryId,
    at: ctx.deps.now(),
    authorId: playerId,
    ...(of.entryId !== undefined ? { of: of.entryId } : {}),
    traitName: name.slice(0, 100),
    sourceTokenId: source.id,
    sourceName: source.name,
    visibility: of.visibility,
    group,
    ...(more.length > 0 ? { more } : {}),
    results,
  };
  return [ctx.appendChat(entry), ...proposals];
}

/** As condições ativas de um token no estado (as do personagem ligado, ou as do token). */
export function activeOf(state: SessionState, token: Token): Token['conditions']['active'] {
  if (token.characterId !== null) return state.characters[token.characterId]?.conditions.active ?? [];
  return token.conditions.active;
}

type TriggerItem = Extract<ChatEntry, { kind: 'turn_trigger' }>['items'][number];

/**
 * O início do turno de um monstro com traços (nota 0094): o Berserk (rola
 * Sangrando; o estado sai quando não está mais), a Regeneration (menos a
 * suspensa e com o Swarm) e o Barbed Hide em quem se agarra com ele.
 * `removed`: os efeitos que saíram, para os lembretes do turno não os citarem.
 */
export function monsterTurnStart(ctx: SessionContext, playerId: string, state: SessionState, token: Token): { items: TriggerItem[]; ops: PatchOp[]; removed: Set<string> } {
  const traits = traitsOf(ctx, token);
  const items: TriggerItem[] = [];
  const ops: PatchOp[] = [];
  const removed = new Set<string>();
  if (traits.length === 0) return { items, ops, removed };

  // Berserk: o estado é um efeito no token, com o lembrete.
  const context: PredicateContext = { shield: false, conditions: ctx.conditionsOf(token).conditions, bloodied: tokenBloodied(token) };
  const budget = createEnvironmentRollBudget();
  let effects = token.spellEffects;
  for (const { effect, holds } of turnStartRolls(traits, context)) {
    const active = effects.find((a) => a.name === effect.name);
    if (active) {
      if (holds !== false) continue;
      effects = effects.filter((a) => a !== active);
      removed.add(active.id);
      items.push({ source: effect.name, text: 'O estado acaba' });
      continue;
    }
    if (holds !== true) continue;
    const result = rollDice(effect.dice, ctx.deps.rng);
    const { total } = result;
    const roll = budget.roll(result);
    const playback = roll ? { roll } : {};
    if (total < effect.min) {
      items.push({ source: effect.name, text: `Rolou ${total} em ${effect.dice} (precisa de ${effect.min})`, ...playback });
      continue;
    }
    effects = [...effects, { id: ctx.deps.newId(), name: effect.name, effects: [{ type: 'reminder' as const, on: 'turn_start' as const, note: effect.note }] }].slice(-MAX_ADJUSTMENTS);
    items.push({ source: effect.name, text: `Rolou ${total} em ${effect.dice}: ${effect.note}`.slice(0, 500), ...playback });
  }
  if (effects !== token.spellEffects) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'spellEffects'), value: effects });

  // Regeneration.
  if (token.hp && !(token.npcDeathSaves && token.dead)) {
    const blocked = noHealingTrait(traits);
    let hp = token.hp;
    for (const heal of monsterTurnStartHeal(traits, hp, (name) => token.spellEffects.some((a) => a.name === suppressedName(name)))) {
      if (blocked !== undefined) {
        items.push({ source: heal.name, text: `${blocked}: não recupera PV` });
        continue;
      }
      const result = applyHitPointChange(hp.max, hp, { kind: 'healing', amount: heal.amount });
      if (result.hpChange <= 0) continue;
      hp = { ...hp, ...result.state };
      items.push({ source: heal.name, healed: result.hpChange });
    }
    if (hp !== token.hp) {
      ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'hp'), value: hp });
      if (token.dead && currentHitPoints(hp.max, hp) > 0) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: false });
    }
  }

  // Barbed Hide: quem o monstro agarra e quem o agarra (Agarrado com `by`).
  const grapples = contactDamageOf(traits, 'grapple_turn_start');
  if (grapples.length > 0) {
    const others = Object.values(state.tokens).filter((t) => t.id !== token.id && t.mapId === token.mapId && !t.dead);
    const held = others.filter((t) => activeOf(state, t).some((c) => c.condition === 'grappled' && c.by === token.id));
    const own = activeOf(state, token).filter((c) => c.condition === 'grappled');
    const holders = own.flatMap((c) => others.filter((t) => t.id === c.by));
    const unknown = own.some((c) => c.by === undefined || !others.some((t) => t.id === c.by));
    const targets = [...new Set([...held, ...holders])];
    for (const contact of grapples) {
      if (targets.length > 0) ops.push(...contactDamage(ctx, playerId, token, contact, targets, { visibility: 'public' }));
      if (unknown) items.push({ source: contact.name, text: `${contact.dice ?? ''} de dano em quem agarra ${token.name} (o mestre aplica)`.trim() });
    }
  }
  return { items, ops, removed };
}
