import { recoverActivityUses } from './activity-uses';
import { recordedDiceTerms } from './damage-playback';
import { availableHitDice, currentHitPoints, exhaustionAfterLongRest, halvedHitDieHealing, lockedExhaustion, hitDieHealing, MIN_HP_TO_REST, OVERCHANNEL_COUNTER, resourcesAfterRest, spellSlotsAfterRest, wanedPenalty } from 'rules-engine';
import { type IntentData, type PatchOp, type Role, type SessionCharacter, type SharedDieFlick, toPointer } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { afflictionsAfterLongRest, maxHpBackAfterLongRest, restRules } from './afflictions';
import { expireInspirations } from './inspiration';
import { changeCharacterHp } from './vitality';

/** Descansos e Dados de Vida (nota 0050). Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

/** Começa um descanso para os personagens: fora do combate e com pelo menos 1 PV cada um. */
export function startRest(ctx: SessionContext, playerId: string, data: IntentData<'rest.start'>): PatchOp[] {
  if (ctx.current.combat) throw violation('Não dá para descansar durante o combate');
  if (ctx.current.rest) throw violation('Já há um descanso em andamento');
  const characters = data.characterIds.map((id) => {
    const character = ctx.current.characters[id];
    if (!character) throw violation('Personagem não encontrado');
    const max = ctx.deps.characterSheet(character)?.hpMax.total;
    if (max === undefined) throw violation(`${character.name} ainda não tem ficha`);
    if (character.deathSaves.dead || currentHitPoints(max, character.hp) < MIN_HP_TO_REST) throw violation(`${character.name} precisa de pelo menos 1 PV para descansar`);
    return character;
  });
  return [
    { op: 'replace', path: '/rest', value: { kind: data.kind, characterIds: data.characterIds } },
    ctx.appendChat({ kind: 'rest', ...ctx.entryBase(playerId), event: 'started', rest: data.kind, characters: characters.map((c) => ({ characterId: c.id, name: c.name })), notes: [] }),
  ];
}

/**
 * Termina o descanso e aplica os benefícios a quem continua nele. Longo: PV
 * cheios, todos os Dados de Vida de volta e Exaustão −1 (SRD 5.2.1, "Long Rest").
 */
export function finishRest(ctx: SessionContext, playerId: string): PatchOp[] {
  const rest = ctx.current.rest;
  if (!rest) throw violation('Não há descanso em andamento');
  const ops: PatchOp[] = [];
  const notes: string[] = [];
  const characters = rest.characterIds.flatMap((id) => {
    const character = ctx.current.characters[id];
    return character ? [character] : [];
  });
  for (const character of characters) {
    // A maldição que tira os benefícios do descanso (Rakshasa, Incubus, Mummy Lord; nota 0137).
    const cursed = restRules(ctx, character).noBenefit[rest.kind];
    if (cursed !== undefined) {
      notes.push(`${character.name}: sem os benefícios do descanso (${cursed})`);
      continue;
    }
    const result = rest.kind === 'long' ? longRest(ctx, playerId, character) : { ops: [], recovered: [] };
    // Espaços de magia: o longo devolve todos; o curto, os da Magia de Pacto (nota 0051).
    const slots = spellSlotsAfterRest(character.spellSlotsSpent, rest.kind);
    const slotsBack = spentSlots(character.spellSlotsSpent) - spentSlots(slots);
    if (slotsBack > 0) {
      result.ops.push({ op: 'replace', path: toPointer('characters', character.id, 'spellSlotsSpent'), value: slots });
      result.recovered.push(`${slotsBack} espaço(s) de magia`);
    }
    // Recursos da ficha: o longo devolve todos; o curto, conforme a recarga de cada um (nota 0052).
    const sheet = ctx.deps.characterSheet(character);
    if (rest.kind === 'long' && character.wizardPreparation && sheet?.spellcasting.classes.some(c => c.classId === 'wizard')) {
      result.ops.push({ op: 'add', path: toPointer('characters', character.id, 'wizardPreparation'), value: { ...character.wizardPreparation, revision: character.wizardPreparation.revision + 1, canChange: true } });
    }
    if (rest.kind === 'long' && character.druidPreparation && sheet?.spellcasting.classes.some(c => c.classId === 'druid')) {
      const previous = character.druidPreparation;
      result.ops.push({ op: 'add', path: toPointer('characters', character.id, 'druidPreparation'), value: { ...previous, revision: previous.revision + 1, canChange: true } });
    }
    const resources = sheet?.resources ?? [];
    // A contagem do Overchannel (nota 0110) só volta no descanso longo.
    const counters = sheet?.overchannel ? [{ id: OVERCHANNEL_COUNTER, recharge: 'long_rest' as const }] : [];
    const after = resourcesAfterRest([...resources, ...counters], character.resourcesSpent, rest.kind);
    const back = resources.flatMap((r) => {
      const returned = (character.resourcesSpent[r.id] ?? 0) - (after[r.id] ?? 0);
      return returned > 0 ? [`${r.name} +${returned}`] : [];
    });
    if (JSON.stringify(after) !== JSON.stringify(character.resourcesSpent)) {
      result.ops.push({ op: 'replace', path: toPointer('characters', character.id, 'resourcesSpent'), value: after });
    }
    result.recovered.push(...back);
    const activityRecovery = recoverActivityUses(ctx, character, rest.kind);
    result.ops.push(...activityRecovery.ops);
    // O que a ficha devolve além do normal (Tireless, Resourceful; nota 0112).
    const extra = restRecovery(character, sheet?.restRecovery ?? [], rest.kind, result.ops);
    result.ops.push(...extra.ops);
    result.recovered.push(...extra.recovered);
    ops.push(...result.ops);
    if (rest.kind === 'long' || result.recovered.length > 0) notes.push(`${character.name}: ${result.recovered.length > 0 ? result.recovered.join(', ') : 'nada a recuperar'}`);
    notes.push(...activityRecovery.notes.map(note => character.name + ': ' + note));
  }
  // A hora do dado de inspiração passou (nota 0079).
  const expired = expireInspirations(ctx);
  notes.push(...expired.notes);
  const finished: PatchOp[] = [
    { op: 'replace', path: '/rest', value: null },
    ...ops,
    ...expired.ops,
    ctx.appendChat({ kind: 'rest', ...ctx.entryBase(playerId), event: 'finished', rest: rest.kind, characters: characters.map((c) => ({ characterId: c.id, name: c.name })), notes: notes.slice(0, 50).map(note => note.slice(0, 200)) }),
  ];
  if (rest.kind !== 'long') return finished;
  // As salvaguardas para combater os contágios e a possessão, depois do descanso (nota 0133).
  return ctx.inSequence(finished, [
    () =>
      characters.flatMap((c) => {
        const after = ctx.current.characters[c.id];
        return after ? afflictionsAfterLongRest(ctx, playerId, after) : [];
      }),
  ]);
}

/** Quantos espaços de magia estão gastos, de todos os tipos. */
/** Tira Exaustão ou dá a Inspiração Heroica no fim do descanso, a partir do que o descanso já mudou. */
function restRecovery(character: SessionCharacter, recovery: NonNullable<ReturnType<SessionContext['deps']['characterSheet']>>['restRecovery'], kind: 'short' | 'long', before: readonly PatchOp[]): { ops: PatchOp[]; recovered: string[] } {
  const mine = recovery.filter((r) => r.rest === kind);
  const ops: PatchOp[] = [];
  const recovered: string[] = [];
  const path = toPointer('characters', character.id, 'conditions');
  const last = before.findLast((op) => op.path === path);
  const conditions = (last && 'value' in last ? last.value : character.conditions) as SessionCharacter['conditions'];
  const less = Math.min(conditions.exhaustion, mine.reduce((sum, r) => sum + r.exhaustion, 0));
  if (less > 0) {
    ops.push({ op: 'replace', path, value: { ...conditions, exhaustion: conditions.exhaustion - less } });
    recovered.push(`Exaustão −${less} (${mine.find((r) => r.exhaustion > 0)?.source.name ?? ''})`);
  }
  const heroic = mine.find((r) => r.heroicInspiration);
  if (heroic && !character.heroicInspiration) {
    ops.push({ op: 'replace', path: toPointer('characters', character.id, 'heroicInspiration'), value: true });
    recovered.push(`Inspiração Heroica (${heroic.source.name})`);
  }
  return { ops, recovered };
}

function spentSlots(spent: SessionCharacter['spellSlotsSpent']): number {
  return Object.values(spent.byLevel).reduce((sum: number, n) => sum + n, 0) + spent.pact;
}

function longRest(ctx: SessionContext, playerId: string, character: SessionCharacter): { ops: PatchOp[]; recovered: string[] } {
  const ops: PatchOp[] = [];
  const recovered: string[] = [];
  const sheet = ctx.deps.characterSheet(character);
  // Restlessness (Sewer Plague; nota 0133): com Exaustão, o descanso longo não devolve PV nem tira Exaustão.
  const restless = restRules(ctx, character).noLongRestRecovery;
  if (restless) recovered.push('Contágio (Restlessness): sem PV nem Exaustão');
  if (sheet && character.hp.damage > 0 && !character.deathSaves.dead && !restless) {
    const healed = changeCharacterHp(ctx, playerId, character, sheet, { kind: 'healing', amount: character.hp.damage });
    ops.push(...healed.ops);
    recovered.push(`PV cheios (+${healed.result.hpChange})`);
  }
  // Os PV máximos tirados pela maldição voltam depois de ela acabar (nota 0137).
  const maxBack = maxHpBackAfterLongRest(ctx, character);
  ops.push(...maxBack.ops);
  if (maxBack.note !== undefined) recovered.push(maxBack.note);
  // A penalidade de voltar dos mortos cai 1 (nota 0139), sobre os ajustes que o descanso já mudou.
  const waned = wanePenalties(character, ops);
  ops.push(...waned.ops);
  recovered.push(...waned.notes);
  const spent = Object.values(character.hitDiceSpent).reduce((sum, n) => sum + n, 0);
  if (spent > 0) {
    ops.push({ op: 'replace', path: toPointer('characters', character.id, 'hitDiceSpent'), value: {} });
    recovered.push(`${spent} Dado(s) de Vida`);
  }
  const { exhaustion, exhaustionFrom } = character.conditions;
  if (exhaustion > 0 && !restless) {
    // A Exaustão presa a uma causa que não acabou (desidratação, desnutrição, sufocamento; nota 0132) fica.
    const level = exhaustionAfterLongRest(exhaustion, lockedExhaustion(exhaustionFrom));
    if (level !== exhaustion) {
      ops.push({ op: 'replace', path: toPointer('characters', character.id, 'conditions', 'exhaustion'), value: level });
      recovered.push(`Exaustão ${exhaustion} → ${level}`);
    } else {
      recovered.push(`Exaustão ${exhaustion}: presa à ${Object.keys(exhaustionFrom ?? {}).map((c) => ({ dehydration: 'desidratação', malnutrition: 'desnutrição', suffocation: 'sufocamento', contagion: 'doença' })[c] ?? c).join(' e à ')}`);
    }
  }
  return { ops, recovered };
}

/** Cada `d20_penalty` com `wanes` cai 1 no descanso longo; no 0, o ajuste sai (Raise Dead; nota 0139). */
function wanePenalties(character: SessionCharacter, before: readonly PatchOp[]): { ops: PatchOp[]; notes: string[] } {
  const path = toPointer('characters', character.id, 'adjustments');
  const last = before.findLast((op) => op.path === path && op.op === 'replace');
  const list = last && 'value' in last ? (last.value as SessionCharacter['adjustments']) : character.adjustments;
  const notes: string[] = [];
  const waning = (a: SessionCharacter['adjustments'][number]) => a.effects.find((e) => e.type === 'd20_penalty' && e.wanes === 'long_rest');
  if (!list.some((a) => waning(a) !== undefined)) return { ops: [], notes };
  const next = list.flatMap((a) => {
    const penalty = waning(a);
    if (penalty?.type !== 'd20_penalty') return [a];
    const value = wanedPenalty(penalty.value);
    notes.push(value > 0 ? `${a.name}: -${value} nos Testes d20` : `${a.name}: acabou`);
    if (value === 0) return a.effects.length > 1 ? [{ ...a, effects: a.effects.filter((e) => e !== penalty) }] : [];
    return [{ ...a, effects: a.effects.map((e) => (e === penalty ? { ...penalty, value } : e)) }];
  });
  return { ops: [{ op: 'replace', path, value: next }], notes };
}

/** Interrompe o descanso de todos, sem benefícios. */
export function cancelRest(ctx: SessionContext, playerId: string, note: string): PatchOp[] {
  const rest = ctx.current.rest;
  if (!rest) return [];
  const characters = rest.characterIds.flatMap((id) => {
    const character = ctx.current.characters[id];
    return character ? [{ characterId: character.id, name: character.name }] : [];
  });
  return [
    { op: 'replace', path: '/rest', value: null },
    ctx.appendChat({ kind: 'rest', ...ctx.entryBase(playerId), event: 'interrupted', rest: rest.kind, characters, notes: [note] }),
  ];
}

export function prepareHitDie(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'hit_dice.spend'>, requireRoll = false) {
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId);
  const rest = ctx.current.rest;
  if (rest?.kind !== 'short' || !rest.characterIds.includes(character.id)) throw violation('Dados de Vida só se gastam num descanso curto');
  const pool = availableHitDice(sheet.hitDice, character.hitDiceSpent).find((h) => h.die === data.die);
  if (!pool || pool.available === 0) throw violation(`${character.name} não tem d${data.die} de Vida disponível`);
  // O dado no máximo (Potion of Vitality) e o dobro (Periapt of Wound Closure; nota 0116).
  const fixedMaximum = sheet.hitDieHealing.maximum;
  if (requireRoll && fixedMaximum) throw violation('Este Dado de Vida concede a cura máxima sem rolagem. Use Gastar na ficha.');
  return { character, sheet, fixedMaximum };
}

/** Gasta um Dado de Vida no descanso curto: o Host rola o dado e soma CON (mínimo 1). */
export function spendHitDie(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'hit_dice.spend'>, manual?: { flick: SharedDieFlick | undefined }): PatchOp[] {
  const { character, sheet, fixedMaximum } = prepareHitDie(ctx, playerId, role, data, manual !== undefined);
  const roll = fixedMaximum ? data.die : ctx.deps.rng.roll(data.die);
  const conModifier = sheet.abilities.con.modifier;
  // Weakness (Sewer Plague; nota 0133): metade da cura com Exaustão.
  const full = hitDieHealing(roll, conModifier, sheet.hitDieHealing.double);
  const weak = restRules(ctx, character).halfHitDice;
  const healed = changeCharacterHp(ctx, playerId, character, sheet, { kind: 'healing', amount: weak ? halvedHitDieHealing(full) : full });
  const key = String(data.die) as keyof SessionCharacter['hitDiceSpent'];
  return [
    { op: 'replace', path: toPointer('characters', character.id, 'hitDiceSpent'), value: { ...character.hitDiceSpent, [key]: (character.hitDiceSpent[key] ?? 0) + 1 } },
    ctx.appendChat({ kind: 'hit_die', ...ctx.entryBase(playerId), ...(manual?.flick ? { sheetLaunch: manual.flick } : {}), characterId: character.id, characterName: character.name, die: data.die, roll, conModifier, healed: healed.result.hpChange, ...(fixedMaximum ? { fixedMaximum: true as const } : recordedDiceTerms(`1d${data.die}`, [{ sides: data.die, value: roll }])), ...(weak ? { halved: true as const } : {}) }),
    ...healed.ops,
  ];
}
