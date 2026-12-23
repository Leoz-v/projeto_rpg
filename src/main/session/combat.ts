import { tokenEquipmentRollEffects } from './token-block';
import { creatureD20, creatureReminders, currentHitPoints, type D20RollInput, d20Mode, d20StepNotes, expiresAt, isDying, isBloodied, nextTurn, resourcesAtTurnStart, rollD20, sheetD20, sortWithFollowers, type TriggerMoment, type TurnExpiry, turnAfterRemoval, withoutDependents } from 'rules-engine';
import { modifierDiceFields, recordedSheetDiceTerms } from './d20-playback';
import { monsterTurnStart } from './monster-damage';
import { digest } from './monster-actions';
import { hazardTurn } from './hazards';
import { afflictionsAtTurnEnd, afflictionsAtTurnStart } from './afflictions';
import { auraDamage, auraSaves, characterAuraDamage } from './monster-auras';
import { applyPatch, type ChatEntry, type Combat, type ConditionState, type TimedEffect, type Intent, type IntentData, type PatchOp, type Role, type SessionCharacter, type SessionState, MAX_TURN_TRIGGER_ITEMS, MAX_COMBATANTS, MAX_INITIATIVE, MIN_INITIATIVE, toPointer } from '../../shared/protocol';
import { type SessionContext, violation, notAllowed } from './context';
import { repeatSavesAt } from './repeat-saves';
import { zoneSavesAtStart } from './spell-zones';
import { advanceAreaRound } from './template-lifetimes';
import { regainReaction } from './damage-reactions';
import { monsterTraitRoll } from './monster-traits';
import { rechargeMonster } from './monsters';
import { cancelRest } from './rest';
import { changeCharacterHp, rollDeathSave } from './vitality';
import { independentNpc, rollNpcDeath } from './npc-death';

/** Combate, iniciativa, turnos, lembretes de turno e fim das durações (notas 0039, 0042 e 0043). Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

/**
 * O Host rola a iniciativa de cada token: a da ficha do personagem ligado,
 * o bônus publicado do monstro, ou +0. Surpresa dá Desvantagem.
 */
export function rollInitiatives(ctx: SessionContext, data: IntentData<'combat.start'>): { combatants: Combat['combatants']; entry: Extract<ChatEntry, { kind: 'initiative_roll' }>['results'] } {
  const surprised = new Set(data.surprisedTokenIds ?? []);
  const rolled = data.tokenIds.map((tokenId) => {
    const token = ctx.token(tokenId);
    const notes: string[] = [];
    let modifier: number;
    let advantage: string[];
    let disadvantage: string[];
    let rules: D20RollInput['rules'];
    let bonusDice: D20RollInput['bonusDice'];
    const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
    const sheet = character ? ctx.deps.characterSheet(character) : undefined;
    const roll = sheet ? sheetD20(sheet, { kind: 'initiative' }) : undefined;
    const creature = ctx.blockOf(token);
    if (roll) {
      modifier = roll.input.modifier;
      advantage = roll.advantage;
      disadvantage = roll.disadvantage;
      rules = roll.input.rules;
      bonusDice = roll.input.bonusDice;
    } else {
      if (!creature) notes.push(token.characterId !== null ? 'Personagem sem ficha: iniciativa +0' : 'Sem ficha nem bloco de monstro: iniciativa +0');
      // Bônus do bloco (ou +0), com a Exaustão e as condições (Incapacitado, Invisível).
      const own = creatureD20({ label: 'Iniciativa', modifier: creature?.initiative ?? 0 }, ctx.conditionsOf(token), { kind: 'initiative' }, {}, [...token.spellEffects, ...tokenEquipmentRollEffects(creature, token, id => ctx.deps.item(id), 'initiative')], monsterTraitRoll(ctx, token, { kind: 'initiative' }));
      bonusDice = own.input.bonusDice;
      rules = own.input.rules;
      modifier = own.input.modifier;
      advantage = own.advantage;
      disadvantage = own.disadvantage;
    }
    if (surprised.has(tokenId)) disadvantage = [...disadvantage, 'Surpresa'];
    const input: D20RollInput = { modifier, mode: d20Mode(advantage.length > 0, disadvantage.length > 0), ...(rules ? { rules } : {}), ...(bonusDice ? { bonusDice } : {}) };
    const result = rollD20(input, ctx.deps.rng);
    const total = Math.max(MIN_INITIATIVE, Math.min(MAX_INITIATIVE, result.total));
    return {
      combatant: { tokenId, initiative: total, modifier },
      result: {
        tokenId,
        name: token.name,
        mode: input.mode,
        dice: result.dice,
        ...modifierDiceFields(result.steps),
        ...recordedSheetDiceTerms(result, input.mode),
        natural: result.natural,
        modifier,
        total,
        notes: [
          ...(advantage.length > 0 ? [`Vantagem: ${advantage.join(', ')}`] : []),
          ...(disadvantage.length > 0 ? [`Desvantagem: ${disadvantage.join(', ')}`] : []),
          ...d20StepNotes(result.steps),
          ...notes,
        ].slice(0, 50),
      },
    };
  });
  return { combatants: rolled.map((r) => r.combatant), entry: rolled.map((r) => r.result) };
}

/** Ordem de turnos pelo motor, com as criaturas invocadas logo depois de quem as invocou (nota 0119); quem estava na vez continua na vez. */
export function ordered(ctx: SessionContext, combatants: Combat['combatants'], current: string | undefined): { combatants: Combat['combatants']; turn: number } {
  const sorted = sortWithFollowers(combatants.map((c) => ({ ...c, initiative: c.initiative ?? 0, modifier: c.modifier ?? 0 })));
  const turn = current === undefined ? 0 : Math.max(0, sorted.findIndex((c) => c.tokenId === current));
  return { combatants: sorted, turn };
}

export function startCombat(ctx: SessionContext, playerId: string, data: IntentData<'combat.start'>): PatchOp[] {
  if (ctx.current.combat) throw violation('Já há um combate em andamento');
  const { combatants, entry } = rollInitiatives(ctx, data);
  const order = ordered(ctx, combatants, undefined);
  const first = order.combatants[order.turn]?.tokenId;
  return [
    // Rolar a iniciativa interrompe o descanso (SRD 5.2.1, "Short Rest").
    ...cancelRest(ctx, playerId, 'Rolaram a iniciativa'),
    ctx.replaceCombat({ round: 1, turn: order.turn, combatants: order.combatants, effects: [] }),
    ctx.appendChat({ kind: 'combat_event', ...ctx.entryBase(playerId), event: 'started', round: 1 }),
    ctx.appendChat({ kind: 'initiative_roll', ...ctx.entryBase(playerId), results: entry }),
    ...data.tokenIds.flatMap((tokenId) => triggers(ctx, playerId, ctx.current, 'initiative', tokenId)),
    ...(first !== undefined ? turnStart(ctx, playerId, ctx.current, first) : []),
  ];
}

export function joinCombat(ctx: SessionContext, playerId: string, data: IntentData<'combat.add'>): PatchOp[] {
  const combat = ctx.combat();
  if (data.tokenIds.some((id) => combat.combatants.some((c) => c.tokenId === id))) throw violation('Token já está no combate');
  if (combat.combatants.length + data.tokenIds.length > MAX_COMBATANTS) throw violation(`No máximo ${MAX_COMBATANTS} combatentes`);
  if (combat.preparing) {
    const added = data.tokenIds.map(id => ({
      tokenId: ctx.token(id).id, initiative: 0, modifier: 0, pendingRoll: true,
      ...(data.surprisedTokenIds?.includes(id) ? { surprised: true } : {}),
    }));
    return [ctx.replaceCombat({ ...combat, combatants: [...combat.combatants, ...added] })];
  }
  const { combatants, entry } = rollInitiatives(ctx, data);
  const order = ordered(ctx, [...combat.combatants, ...combatants], combat.combatants[combat.turn]?.tokenId);
  return [
    ctx.replaceCombat({ ...combat, turn: order.turn, combatants: order.combatants }),
    ctx.appendChat({ kind: 'initiative_roll', ...ctx.entryBase(playerId), results: entry }),
    ...data.tokenIds.flatMap((tokenId) => triggers(ctx, playerId, ctx.current, 'initiative', tokenId)),
  ];
}

function roundEvents(combat: Combat, round: number): Pick<Combat, 'events'> {
  return combat.events ? { events: combat.events.filter(event => event.expires > round) } : {};
}

/** Tira o token do combate (se estiver nele); o último a sair encerra o combate. */
export function leaveCombat(ctx: SessionContext, playerId: string, tokenId: string): PatchOp[] {
  const combat = ctx.current.combat;
  const index = combat ? combat.combatants.findIndex((c) => c.tokenId === tokenId) : -1;
  if (!combat || index < 0) return [];
  const position = turnAfterRemoval(combat, index, combat.combatants.length);
  if (!position || !combat.combatants.some(c => (!c.event || c.placeholder) && c.tokenId !== tokenId)) {
    if (combat.preparing) return [ctx.replaceCombat(null)];
    const all = expire(ctx, combat, () => true, playerId);
    return [...all.ops, ctx.replaceCombat(null), ctx.appendChat({ kind: 'combat_event', ...ctx.entryBase(playerId), event: 'ended', round: combat.round })];
  }
  const remaining = combat.combatants.filter((_, i) => i !== index);
  if (combat.preparing) return [ctx.replaceCombat({ ...combat, turn: 0, combatants: remaining })];
  // Durações presas aos turnos de quem saiu não teriam fim: terminam agora, como os efeitos que ele causou ou sofria.
  const expired = expire(ctx, combat, (until) => until.tokenId === tokenId, playerId, (e) => e.sourceTokenId === tokenId || e.targetTokenId === tokenId);
  const combatants = remaining.filter(c => !c.event?.expires || c.event.expires > position.round);
  return ctx.inSequence([
    ...expired.ops,
    ctx.replaceCombat({ ...combat, ...roundEvents(combat, position.round), round: position.round, turn: position.turn, combatants, effects: expired.effects }),
    ...(position.newRound ? [ctx.appendChat({ kind: 'combat_event', ...ctx.entryBase(playerId), event: 'round', round: position.round })] : []),
  ], [() => advanceAreaRound(ctx, combat)]);
}

export function changeOrder(ctx: SessionContext, playerId: string, intent: Extract<Intent, { kind: 'combat.reroll' | 'combat.reorder' | 'combat.roll' }>): PatchOp[] {
  const combat = ctx.combat();
  const current = combat.combatants[combat.turn]?.tokenId;
  const leads = combat.combatants.filter(c => !c.follows);
  const updates = new Map<string, Partial<Combat['combatants'][number]>>();
  const chat: PatchOp[] = [];
  const surprised = (ids: string[]) => combat.preparing ? leads.filter(c => c.surprised && ids.includes(c.tokenId)).map(c => c.tokenId) : [];
  if (intent.kind === 'combat.roll') {
    const { tokenId } = intent.data;
    if (!leads.some(c => c.tokenId === tokenId && c.pendingRoll)) throw violation('Iniciativa já definida');
    const rolled = rollInitiatives(ctx, { tokenIds: [tokenId], surprisedTokenIds: surprised([tokenId]) });
    updates.set(tokenId, { ...rolled.combatants[0], pendingRoll: false });
    chat.push(ctx.appendChat({ kind: 'initiative_roll', ...ctx.entryBase(playerId), results: rolled.entry }));
  } else if (intent.kind === 'combat.reorder') {
    const from = leads.findIndex(c => c.tokenId === intent.data.tokenId);
    const to = leads.findIndex(c => c.tokenId === intent.data.destination);
    const moved = leads[from];
    if (!moved || to < 0) throw violation('Invocações acompanham o invocador');
    leads.splice(from, 1);
    leads.splice(to, 0, moved);
    const upper = leads[to - 1]?.initiative ?? MAX_INITIATIVE + 1;
    const lower = leads[to + 1]?.initiative ?? MIN_INITIATIVE - 1;
    if (upper - lower > 1) {
      updates.set(moved.tokenId, { pendingRoll: false, initiative: to === 0 ? lower + 1 : upper - 1 });
    } else {
      // Integer initiatives cannot split a tie. Keep adjacent scores where possible.
      let ceiling = MAX_INITIATIVE;
      leads.forEach((c, index) => {
        const floor = MIN_INITIATIVE + leads.length - index - 1;
        const initiative = Math.max(floor, Math.min(ceiling, c.initiative ?? 0));
        updates.set(c.tokenId, { initiative });
        ceiling = initiative - 1;
      });
    }
  } else {
    const { scope } = intent.data;
    if (scope === 'reset') {
      leads.filter(c => !c.event).forEach(c => updates.set(c.tokenId, { initiative: 0, pendingRoll: true }));
    } else {
      const tokenIds = leads.filter(c => !c.event && (!combat.preparing || c.pendingRoll)).map(c => c.tokenId).filter(id => scope === 'all' || (!ctx.token(id).characterId && !ctx.token(id).ownerIds.length));
      if (!tokenIds.length) throw violation('Nenhuma iniciativa disponível para rolar');
      const rolled = rollInitiatives(ctx, { tokenIds, surprisedTokenIds: surprised(tokenIds) });
      rolled.combatants.forEach(c => updates.set(c.tokenId, { ...c, pendingRoll: false }));
      chat.push(ctx.appendChat({ kind: 'initiative_roll', ...ctx.entryBase(playerId), results: rolled.entry }));
    }
  }
  const order = ordered(ctx, combat.combatants.map(c => ({ ...c, ...updates.get(c.tokenId) })), current);
  return [ctx.replaceCombat({ ...combat, ...order }), ...chat];
}

export function setInitiative(ctx: SessionContext, tokenId: string, initiative: number): PatchOp[] {
  const combat = ctx.combat();
  const index = ctx.combatant(tokenId);
  const combatants = combat.combatants.map((c, i) => (i === index ? { ...c, initiative, pendingRoll: false } : c));
  const order = ordered(ctx, combatants, combat.combatants[combat.turn]?.tokenId);
  return [ctx.replaceCombat({ ...combat, turn: order.turn, combatants: order.combatants })];
}

const withoutTurnDamage = (combat: Combat): Combat => {
  const rest = { ...combat };
  delete rest.turnDamage;
  return rest;
};

export function advanceTurn(ctx: SessionContext, playerId: string, role: Role): PatchOp[] {
  const combat = ctx.combat();
  if (combat.preparing) throw violation('Combate ainda não iniciado');
  if (role !== 'gm') {
    const current = combat.combatants[combat.turn];
    const token = current ? ctx.current.tokens[current.tokenId] : undefined;
    if (!token || !ctx.controls(playerId, token)) throw notAllowed('Só o mestre ou quem controla o combatente da vez passa o turno');
  }
  const position = nextTurn(combat, combat.combatants.length);
  // Termina o que vai até o fim do turno que acabou e até o início do turno que começa.
  const combatants = position.newRound
    ? combat.combatants.filter(c => !c.event?.expires || c.event.expires > position.round)
    : combat.combatants;
  const out = combat.combatants[combat.turn];
  const incoming = combatants[position.turn];
  // Manual tracker counters are independent of the rules engine's action costs.
  const refreshed = combatants.map(c => {
    const reset = c === incoming && c.spent;
    const reveal = combat.options?.hideFirst && combat.round === 1 && (c === incoming || c === out);
    return reset || reveal ? { ...c, ...(reset ? { spent: {} } : {}), ...(reveal ? { revealed: true } : {}) } : c;
  });
  // Event turns have no creature, so never run a save or a creature trigger for them.
  const ended = out?.event ? undefined : out?.tokenId;
  const started = incoming?.event ? undefined : incoming?.tokenId;
  const events: TurnExpiry[] = [
    ...(ended !== undefined ? [{ at: 'turn_end' as const, tokenId: ended, round: combat.round }] : []),
    ...(started !== undefined ? [{ at: 'turn_start' as const, tokenId: started, round: position.round }] : []),
  ];
  const expired = expire(ctx, combat, (until) => events.some((e) => expiresAt(until, e)), playerId);
  // Lembretes e cura com o estado depois das durações encerradas (nota 0043).
  const after = expired.ops.length > 0 ? applyPatch(ctx.current, expired.ops) : ctx.current;
  const endOps = ended !== undefined ? triggers(ctx, playerId, after, 'turn_end', ended) : [];
  // As salvaguardas repetidas do fim do turno (nota 0144), com o estado depois do resto do fim do turno.
  const done = [...expired.ops, ...endOps];
  const repeatEnd = ended !== undefined ? ctx.inSequence(done, [() => repeatSavesAt(ctx, playerId, ended, 'turn_end')]).slice(done.length) : [];
  const beforeStart = repeatEnd.length > 0 ? applyPatch(after, [...endOps, ...repeatEnd]) : endOps.length > 0 ? applyPatch(after, endOps) : after;
  const startOps = started !== undefined ? turnStart(ctx, playerId, beforeStart, started) : [];
  const begun = [...done, ...repeatEnd, ...startOps];
  const repeatStart = started !== undefined ? ctx.inSequence(begun, [() => repeatSavesAt(ctx, playerId, started, 'turn_start')]).slice(begun.length) : [];
  const advanced = [
    ...(position.newRound ? [ctx.appendChat({ kind: 'combat_event', ...ctx.entryBase(playerId), event: 'round', round: position.round })] : []),
    ...expired.ops,
    ...endOps,
    ...repeatEnd,
    ...startOps,
    ...repeatStart,
    // O dano por tipo do turno zera (Loathsome Limbs; nota 0120).
    ctx.replaceCombat({ ...withoutTurnDamage(combat), combatants: refreshed, ...roundEvents(combat, position.round), round: position.round, turn: position.turn, effects: expired.effects, ...regainReaction(ctx, combat, started) }),
  ];
  // As áreas de magia em que o token começa o turno (Stinking Cloud; nota 0146), já no turno novo.
  return ctx.inSequence(advanced, [() => advanceAreaRound(ctx, combat), ...(started !== undefined ? [() => zoneSavesAtStart(ctx, playerId, started)] : [])]);
}

/**
 * Lembretes (`reminder`) e cura do início do turno (`turn_start_heal`) da
 * ficha do personagem ligado ao token, no momento `on`, avaliados em `state`
 * (nota 0043). A cura entra nos PV do personagem; tudo vai numa entrada
 * `turn_trigger`, só se houver algo a dizer. Um monstro só tem os
 * lembretes dos efeitos no token e os traços do início do turno.
 */
export function triggers(ctx: SessionContext, playerId: string, state: SessionState, on: TriggerMoment, tokenId: string): PatchOp[] {
  const token = state.tokens[tokenId];
  // Os perigos que duram turnos (em chamas, sufocando; nota 0132).
  const hazards = token && (on === 'turn_start' || on === 'turn_end') ? hazardTurn(ctx, playerId, token, on) : [];
  // Os contágios e a possessão (nota 0133): o que se espalha no início do turno; o riso e o demônio no fim.
  const afflictions = token && on === 'turn_start' ? () => afflictionsAtTurnStart(ctx, playerId, token) : token && on === 'turn_end' ? () => afflictionsAtTurnEnd(ctx, playerId, token) : undefined;
  return [...(afflictions ? ctx.inSequence(hazards, [afflictions]) : hazards), ...turnTriggers(ctx, playerId, state, on, tokenId)];
}

function turnTriggers(ctx: SessionContext, playerId: string, state: SessionState, on: TriggerMoment, tokenId: string): PatchOp[] {
  const token = state.tokens[tokenId];
  const character = token && token.characterId !== null ? state.characters[token.characterId] : undefined;
  if (!token) return [];
  if (!character) {
    // Monstro: os traços do início do turno (Regeneration, Berserk, Barbed Hide; nota 0094) e os lembretes dos efeitos no token (nota 0062).
    const start = on === 'turn_start' ? monsterTurnStart(ctx, playerId, state, token) : { items: [], ops: [], removed: new Set<string>() };
    // A digestão de quem ele engoliu (Swallow; nota 0097).
    if (on === 'turn_start' || on === 'turn_end') start.ops.push(...digest(ctx, playerId, state, token, on));
    // O dano das auras no fim do turno do dono (Fire Aura; nota 0100).
    if (on === 'turn_end') start.ops.push(...auraDamage(ctx, playerId, state, token));
    const reminders = creatureReminders(
      token.spellEffects.filter((a) => !start.removed.has(a.id)),
      on,
    ).map((r) => ({ source: r.source.slice(0, 100), text: r.text.slice(0, 500) }));
    const items = [...start.items, ...reminders];
    if (items.length === 0) return start.ops;
    return [ctx.appendChat({ kind: 'turn_trigger', ...ctx.entryBase(playerId), on, tokenId, name: token.name, items: items.slice(0, MAX_TURN_TRIGGER_ITEMS) }), ...start.ops];
  }
  const sheet = ctx.deps.characterSheet(character);
  if (!sheet) return [];
  const max = sheet.hpMax.total;
  let current = character;
  const healOps: PatchOp[] = [];
  const items: Extract<ChatEntry, { kind: 'turn_trigger' }>['items'] = [];
  for (const trigger of sheet.triggers) {
    if (trigger.on !== on) continue;
    if (trigger.kind === 'reminder') {
      items.push({ source: trigger.source.name.slice(0, 100), text: trigger.text.slice(0, 500) });
      continue;
    }
    // Heroic Rally: Sangrando e com pelo menos 1 PV (com 0 PV, a criatura está morrendo).
    if (current.deathSaves.dead) continue;
    if (trigger.bloodiedOnly && (currentHitPoints(max, current.hp) < 1 || !isBloodied(max, current.hp))) continue;
    // Aura of Life (nota 0139): só quem começa o turno com 0 PV.
    if (trigger.atZero && currentHitPoints(max, current.hp) > 0) continue;
    const healed = changeCharacterHp(ctx, playerId, current, sheet, { kind: 'healing', amount: trigger.amount });
    if (healed.result.hpChange <= 0) continue;
    current = healed.after;
    healOps.push(...healed.ops);
    items.push({ source: trigger.source.name.slice(0, 100), healed: healed.result.hpChange });
  }
  if (items.length === 0) return [];
  return [
    ctx.appendChat({ kind: 'turn_trigger', ...ctx.entryBase(playerId), on, tokenId, name: token.name, items: items.slice(0, MAX_TURN_TRIGGER_ITEMS) }),
    ...healOps,
  ];
}

/**
 * Início do turno do token: primeiro a Salvaguarda contra a Morte (se o
 * personagem ligado está morrendo e não tem a cura de quem está com 0 PV,
 * a Aura of Life), depois os lembretes e a cura do turno, com o estado
 * depois da rolagem.
 */
export function turnStart(ctx: SessionContext, playerId: string, state: SessionState, tokenId: string): PatchOp[] {
  const token = state.tokens[tokenId];
  const character = token && token.characterId !== null ? state.characters[token.characterId] : undefined;
  const sheet = character ? ctx.deps.characterSheet(character) : undefined;
  const dying = character !== undefined && sheet !== undefined && isDying(currentHitPoints(sheet.hpMax.total, character.hp), character.deathSaves);
  // Aura of Life (nota 0139): quem começa o turno com 0 PV na aura recupera 1 PV antes da salvaguarda, e não a rola.
  const auraOfLife = sheet?.triggers.some((t) => t.kind === 'heal' && t.atZero === true) === true;
  const npcDying = token && independentNpc(token) && token.hp && token.npcDeathSaves && !token.dead && isDying(currentHitPoints(token.hp.max, token.hp), token.npcDeathSaves);
  const save = dying && !auraOfLife ? rollDeathSave(ctx, playerId, state, character.id) : npcDying ? rollNpcDeath(ctx, playerId, token) : [];
  // Recargas do monstro (nota 0064).
  const afterSave = save.length > 0 ? applyPatch(state, save) : state;
  const recharge = rechargeMonster(ctx, playerId, afterSave, tokenId);
  // Os usos que voltam no início do turno (Peerless Aim; nota 0105).
  const refill = character && sheet ? resourcesAtTurnStart(sheet.resources, character.resourcesSpent) : undefined;
  const refilled: PatchOp[] =
    character && refill && Object.keys(refill).length !== Object.keys(character.resourcesSpent).length
      ? [{ op: 'replace', path: toPointer('characters', character.id, 'resourcesSpent'), value: refill }]
      : [];
  // As auras dos monstros em quem começa o turno nelas (Fear Aura, Stench; nota 0100).
  return [...save, ...refilled, ...recharge, ...triggers(ctx, playerId, afterSave, 'turn_start', tokenId), ...auraSaves(ctx, playerId, state, tokenId), ...characterAuraDamage(ctx, playerId, state, tokenId)];
}

/**
 * Termina as condições com duração e os efeitos temporários cujo `until`
 * passa no teste (ou que `alsoEffect` manda terminar), com o registro no
 * chat. Devolve os efeitos que continuam e as operações.
 */
export function expire(
  ctx: SessionContext,
  combat: Combat,
  isOver: (until: TurnExpiry) => boolean,
  playerId: string,
  alsoEffect: (effect: TimedEffect) => boolean = () => false,
): { effects: TimedEffect[]; ops: PatchOp[] } {
  const ops: PatchOp[] = [];
  const prune = (state: ConditionState, path: string, target: { characterId: string } | { tokenId: string }, name: string): void => {
    const over = state.active.filter((c) => c.until !== undefined && isOver(c.until));
    if (over.length === 0) return;
    ops.push({ op: 'replace', path, value: { ...state, active: withoutDependents(state.active.filter((c) => !over.includes(c))) } });
    for (const c of over) {
      ops.push(ctx.appendChat({ kind: 'condition_changed', ...ctx.entryBase(playerId), target, targetName: name, change: { kind: 'removed', condition: c.condition }, notes: ['Fim da duração'] }));
    }
  };
  // Efeitos de magia por um turno (Shield; nota 0063).
  const pruneEffects = (list: SessionCharacter['adjustments'], path: string, who: { characterId: string } | { tokenId: string }, name: string): void => {
    const over = list.filter((a) => a.until !== undefined && isOver(a.until));
    if (over.length === 0) return;
    ops.push({ op: 'replace', path, value: list.filter((a) => !over.includes(a)) });
    for (const a of over) {
      ops.push(ctx.appendChat({ kind: 'spell_effect_ended', ...ctx.entryBase(playerId), ...who, characterName: name, effectName: a.name.slice(0, 100), reason: 'duration' }));
    }
  };
  for (const character of Object.values(ctx.current.characters)) {
    pruneEffects(character.adjustments, toPointer('characters', character.id, 'adjustments'), { characterId: character.id }, character.name);
    prune(character.conditions, toPointer('characters', character.id, 'conditions'), { characterId: character.id }, character.name);
  }
  for (const token of Object.values(ctx.current.tokens)) {
    pruneEffects(token.spellEffects, toPointer('tokens', token.id, 'spellEffects'), { tokenId: token.id }, token.name);
    if (token.characterId === null) prune(token.conditions, toPointer('tokens', token.id, 'conditions'), { tokenId: token.id }, token.name);
  }
  const effects: TimedEffect[] = [];
  for (const effect of combat.effects) {
    if (!isOver(effect.until) && !alsoEffect(effect)) {
      effects.push(effect);
      continue;
    }
    ops.push(ctx.appendChat(timedEffectEntry(ctx, playerId, 'ended', effect)));
  }
  return { effects, ops };
}

export function timedEffectEntry(ctx: SessionContext, playerId: string, event: 'started' | 'ended', effect: TimedEffect): ChatEntry {
  const target = ctx.current.tokens[effect.targetTokenId];
  return {
    kind: 'timed_effect',
    ...ctx.entryBase(playerId),
    event,
    effect: effect.kind,
    ...(effect.damageType !== undefined ? { damageType: effect.damageType } : {}),
    sourceName: ctx.current.tokens[effect.sourceTokenId]?.name ?? 'Token removido',
    targetTokenId: effect.targetTokenId,
    targetName: target?.name ?? 'Token removido',
  };
}
