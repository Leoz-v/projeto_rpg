import { singleTest } from './roll-advantage';
import { modifierDiceFields, recordedSheetDiceTerms, type ModifierDice } from './d20-playback';
import { applyHitPointChange, clampHitPoints, withInstanceMaximum, DEATH_SAVE_DC, currentHitPoints, d20StepNotes, type DerivedSheet, effectiveConditions, deathAfterDamage, deathAfterHealing, type DeathSaveState, type HitPointChange, type HitPointResult, resolveDeathSave, concentrationDc, rollD20, sheetD20, shouldApplyZeroHpExhaustion, withoutDependents } from 'rules-engine';
import { MAX_EXHAUSTION_LEVEL, MAX_HIT_POINTS, type ChatEntry, type ConditionState, type IntentData, type PatchOp, type Role, type SessionCharacter, type SessionState, toPointer } from '../../shared/protocol';
import { type SessionContext, violation, notAllowed } from './context';
import { damageEndsConditions } from './conditions';
import { canInspire, pendingInspiration } from './inspiration';
import { endTokenConcentration, tokenDamaged } from './monster-concentration';
import { liftSpellConditions } from './spell-effects';
import { zeroHpWait } from './zero-hp';
import { zeroHpWard } from './protector';
import { deathWard } from './revival';
import { deathBurst } from './monster-auras';
import { npcDeathDamage } from './npc-death';
import { curseBlocksHealing } from './afflictions';
import { campaignHomebrewRules } from './homebrew-rules';

/** Pontos de vida, Salvaguardas contra a Morte (nota 0044) e Concentração (nota 0045). Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

/**
 * Dano, cura e PV temporários (regras no motor, `applyHitPointChange`). O
 * mestre muda qualquer um; o jogador, o próprio personagem e os próprios
 * tokens. Cair a 0 PV, morte e Salvaguardas contra a Morte são da Fase 5.
 */
export function changeHp(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'hp.change'>): PatchOp[] {
  const { change } = data;
  if ('characterId' in data.target) {
    if (change.kind === 'max') throw violation('Os PV máximos de um personagem vêm da ficha');
    const character = ctx.ownCharacter(playerId, role, data.target.characterId);
    const sheet = ctx.deps.characterSheet(character);
    if (!sheet) throw violation('O personagem ainda não tem ficha (defina os atributos)');
    const ops = changeCharacterHp(ctx, playerId, character, sheet, { kind: change.kind, amount: change.amount }, false, true, role === 'gm').ops;
    return change.kind === 'damage' && change.amount > 0 ? [...ops, ...damageEndsConditions(ctx, playerId, undefined, character.id, undefined, ops)] : ops;
  }
  const token = ctx.token(data.target.tokenId);
  if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
  const path = toPointer('tokens', token.id, 'hp');
  if (change.kind === 'max') {
    if (change.amount < 1) throw violation('PV máximos precisam ser pelo menos 1');
    const adjustment = token.hp?.tempMax ?? 0;
    const max = change.amount + adjustment;
    if (max < 1 || max > MAX_HIT_POINTS) throw violation('PV máximos efetivos fora do limite');
    const state = token.hp && adjustment !== 0 ? withInstanceMaximum(token.hp, change.amount, adjustment)
      : { max, ...clampHitPoints(max, token.hp ?? { damage: 0, temp: 0 }) };
    const ops: PatchOp[] = [{ op: 'replace', path, value: state }];
    if (currentHitPoints(max, state) === 0 && !token.dead && !token.npcDeathSaves) {
      ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: true });
      if (token.concentration) ops.push(...endTokenConcentration(ctx, playerId, token, 'dead'));
    }
    return ops;
  }
  if (token.hp === null) throw violation(token.characterId ? 'Mude os PV no personagem' : 'Este token não tem PV (defina os PV máximos)');
  if (token.npcDeathSaves && token.dead && change.kind === 'healing') throw violation('O mestre precisa reviver o PdM antes de curar');
  const result = applyHitPointChange(token.hp.max, token.hp, { kind: change.kind, amount: change.amount });
  const hp = { ...token.hp, ...result.state };
  const current = currentHitPoints(token.hp.max, result.state);
  const ops: PatchOp[] = [{ op: 'replace', path, value: hp }];
  if (token.npcDeathSaves) {
    if (change.kind === 'damage') ops.push(...npcDeathDamage(ctx, playerId, token, result, false));
  } else if (current === 0 && !token.dead) {
    ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: true });
    // As explosões ao morrer (Death Burst; nota 0101).
    if (token.characterId === null) ops.push(...deathBurst(ctx, playerId, token));
  } else if (change.kind === 'healing' && current > 0 && token.dead) {
    ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'dead'), value: false });
  }
  if (change.kind === 'damage') ops.push(...tokenDamaged(ctx, playerId, token, hp, Math.trunc(change.amount)));
  if (change.kind === 'damage' && change.amount > 0) ops.push(...damageEndsConditions(ctx, playerId, token, undefined, undefined, ops));
  return ops;
}

/** Algum token do personagem está no combate. */
export function inCombat(ctx: SessionContext, characterId: string): boolean {
  const combat = ctx.current.combat;
  return combat !== null && combat.combatants.some((c) => ctx.current.tokens[c.tokenId]?.characterId === characterId);
}

/**
 * O Host rola a Salvaguarda contra a Morte com a ficha (Vantagens, regras do
 * d20, bônus de `save.all`) e aplica o resultado pelo motor: 20 recupera 1
 * PV, 1 conta duas falhas, três sucessos estabilizam, três falhas matam.
 */
export function rollDeathSave(ctx: SessionContext, playerId: string, state: SessionState, characterId: string): PatchOp[] {
  const character = state.characters[characterId];
  const sheet = character ? ctx.deps.characterSheet(character) : undefined;
  if (!character || !sheet) return [];
  const roll = sheetD20(sheet, { kind: 'death_save' });
  if (!roll) return [];
  const result = rollD20(roll.input, ctx.deps.rng);
  const notes = [
    ...(roll.advantage.length > 0 ? [`Vantagem: ${roll.advantage.join(', ')}`] : []),
    ...(roll.disadvantage.length > 0 ? [`Desvantagem: ${roll.disadvantage.join(', ')}`] : []),
    ...d20StepNotes(result.steps),
  ];
  const rolled: DeathRoll = { mode: roll.input.mode, dice: result.dice, natural: result.natural, modifier: roll.input.modifier, total: result.total, natural1: result.fumble, natural20: result.critical, ...modifierDiceFields(result.steps), ...recordedSheetDiceTerms(result, roll.input.mode) };
  // A falha com algo à mão que mude o resultado espera o dono (nota 0080); o 1 natural, só um uso que muda o d20 (nota 0087).
  const { outcome } = resolveDeathSave(character.deathSaves, rolled);
  if ((outcome === 'failure' || outcome === 'two_failures') && canInspire(character, sheet, 'save', result, true)) {
    return [
      pendingInspiration(ctx, {
        characterId: character.id,
        characterName: character.name,
        label: 'Salvaguarda contra a Morte',
        dc: DEATH_SAVE_DC,
        roll: { mode: rolled.mode, dice: rolled.dice, natural: rolled.natural, modifier: rolled.modifier, total: rolled.total,
          ...modifierDiceFields(result.steps), ...(rolled.diceTerms ? { diceTerms: rolled.diceTerms } : {}), notes: notes.slice(0, 50) },
        wait: { kind: 'death' },
      }),
    ];
  }
  return applyDeathSave(ctx, playerId, character, sheet, rolled, notes);
}

/** O d20 de uma Salvaguarda contra a Morte. */
export interface DeathRoll {
  mode: 'normal' | 'advantage' | 'disadvantage';
  dice: number[];
  natural: number;
  modifier: number;
  total: number;
  natural1: boolean;
  natural20: boolean;
  modifierDice?: ModifierDice;
  diceTerms?: Extract<ChatEntry, { kind: 'death_save' }>['diceTerms'];
}

/** Aplica o resultado da Salvaguarda contra a Morte pelo motor e publica o `death_save`. */
export function applyDeathSave(ctx: SessionContext, playerId: string, character: SessionCharacter, sheet: DerivedSheet, rolled: DeathRoll, rollNotes: string[]): PatchOp[] {
  const resolved = resolveDeathSave(character.deathSaves, rolled);
  const notes = [...rollNotes];
  let ops: PatchOp[];
  let deathSaves = resolved.state;
  const base = ctx.entryBase(playerId);
  if (resolved.outcome === 'revived') {
    const healed = changeCharacterHp(ctx, playerId, character, sheet, { kind: 'healing', amount: 1 }, false, false, false, base.id);
    ops = healed.ops;
    deathSaves = healed.after.deathSaves;
    notes.push('20: recupera 1 PV');
  } else {
    ops = [{ op: 'replace', path: toPointer('characters', character.id, 'deathSaves'), value: deathSaves }];
    if (resolved.outcome === 'two_failures') notes.push('1: duas falhas');
    if (deathSaves.stable) notes.push('Três sucessos: Estável');
    if (deathSaves.dead) notes.push('Três falhas: morto');
  }
  return [
    ctx.appendChat({
      kind: 'death_save',
      ...base,
      characterId: character.id,
      characterName: character.name,
      mode: rolled.mode,
      dice: rolled.dice,
      ...(rolled.modifierDice ? { modifierDice: rolled.modifierDice } : {}),
      ...(rolled.diceTerms ? { diceTerms: rolled.diceTerms } : {}),
      natural: rolled.natural,
      modifier: rolled.modifier,
      total: rolled.total,
      outcome: resolved.outcome,
      deathSaves,
      notes: notes.slice(0, 50),
    }),
    ...ops,
  ];
}

export function deathStateEntry(ctx: SessionContext, playerId: string, character: SessionCharacter, cause: Extract<ChatEntry, { kind: 'death_state' }>['cause'], deathSaves: DeathSaveState, notes: string[], revealWith?: string): PatchOp {
  return ctx.appendChat({ kind: 'death_state', ...ctx.entryBase(playerId), characterId: character.id, characterName: character.name, cause, deathSaves, notes, ...(revealWith ? { revealWith } : {}) });
}

/**
 * Mudança de PV de um personagem com as regras de 0 PV (motor,
 * `engine/death.ts`): cair a 0 deixa Inconsciente (dano massivo mata), dano
 * com 0 PV conta falhas, recuperar PV zera a contagem e tira o Inconsciente.
 * Um personagem morto não recupera PV. Devolve as operações (PV, condições,
 * Salvaguardas contra a Morte e os registros no chat) e o personagem depois.
 * `log: false` omite o `death_state` (quem chama já registra, como a rolagem).
 */
export function changeCharacterHp(
  ctx: SessionContext,
  playerId: string,
  character: SessionCharacter,
  sheet: DerivedSheet,
  change: HitPointChange,
  critical = false,
  log = true,
  /** A cura do mestre pela tela passa por cima da maldição (o override manual). */
  gmHealing = false,
  revealWith?: string,
): { ops: PatchOp[]; result: HitPointResult; after: SessionCharacter } {
  if (change.kind === 'healing' && character.deathSaves.dead) throw violation(`${character.name} está morto: o mestre o revive antes de curar`);
  const max = sheet.hpMax.total;
  const warded: PatchOp[] = [];
  // A maldição que não deixa recuperar PV (as múmias, o Aboleth; nota 0137).
  const curse = change.kind === 'healing' && !gmHealing && change.amount > 0 ? curseBlocksHealing(ctx, character) : undefined;
  if (curse !== undefined) {
    warded.push(
      ctx.appendChat({ kind: 'affliction', ...ctx.entryBase(playerId), characterId: character.id, characterName: character.name, afflictionName: curse.slice(0, 100), event: 'symptoms', notes: [`A cura não vale: ${Math.trunc(change.amount)} PV perdidos`] }),
    );
  }
  let result = applyHitPointChange(max, character.hp, curse !== undefined ? { kind: 'healing', amount: 0 } : change);
  // Death Ward (nota 0139): a primeira vez que cairia a 0 PV, mesmo com dano massivo, fica com 1 PV.
  const ward = change.kind === 'damage' && result.droppedToZero ? deathWard(ctx, { characterId: character.id, name: character.name, list: character.adjustments }) : undefined;
  if (ward) {
    result = { ...result, state: { ...result.state, damage: max - ward.hp }, droppedToZero: false, massiveDamage: false };
    warded.push(...ward.ops(playerId));
  }
  // Gift of the Protectors (nota 0112): caiu a 0 sem morrer, com a marca de quem protege, fica com 1 PV.
  if (change.kind === 'damage' && result.droppedToZero && !result.massiveDamage) {
    const ward = zeroHpWard(ctx, Object.values(ctx.current.tokens).filter((t) => t.characterId === character.id).map((t) => t.id));
    if (ward) {
      result = { ...result, state: { ...result.state, damage: max - ward.hp }, droppedToZero: false };
      warded.push(...ward.ops(playerId, character.name));
    }
  }
  let { conditions, deathSaves } = character;
  const notes: string[] = [];
  const hasUnconscious = conditions.active.some((c) => c.condition === 'unconscious');
  let condition: { kind: 'added' | 'removed'; note: string } | undefined;
  let zeroHpExhaustion: { from: number; to: number } | undefined;
  if (change.kind === 'damage') {
    const death = deathAfterDamage(deathSaves, result, critical);
    deathSaves = death.state;
    if (death.event === 'unconscious' && !hasUnconscious) {
      conditions = { ...conditions, active: [...conditions.active, { condition: 'unconscious' }] };
      condition = { kind: 'added', note: 'Caiu a 0 PV' };
    }
    if (result.droppedToZero && !deathSaves.dead) {
      const zeroRule = campaignHomebrewRules(ctx).zeroHpExhaustion;
      const immuneToExhaustion = sheet.defenses.conditionImmunities.some((c) => c.condition === 'exhaustion');
      if (shouldApplyZeroHpExhaustion(zeroRule, inCombat(ctx, character.id)) && !immuneToExhaustion && conditions.exhaustion < MAX_EXHAUSTION_LEVEL) {
        const from = conditions.exhaustion;
        const to = Math.min(MAX_EXHAUSTION_LEVEL, from + 1);
        conditions = { ...conditions, exhaustion: to };
        zeroHpExhaustion = { from, to };
        if (to >= MAX_EXHAUSTION_LEVEL) {
          deathSaves = { ...deathSaves, dead: true };
          notes.push(`Exaustão ${MAX_EXHAUSTION_LEVEL} (0 PV): morto`);
        }
      }
    }
    if (death.event === 'dead') notes.push(result.massiveDamage ? 'Dano massivo: morte instantânea' : 'Três falhas: morto');
    if (death.event === 'failure') notes.push('Dano com 0 PV: uma falha');
    if (death.event === 'two_failures') notes.push('Acerto Crítico com 0 PV: duas falhas');
    if (character.deathSaves.stable && !deathSaves.stable) notes.push('Deixou de estar Estável');
  } else if (change.kind === 'healing' && result.hpChange > 0 && currentHitPoints(max, character.hp) === 0) {
    deathSaves = deathAfterHealing(deathSaves);
    if (hasUnconscious) {
      conditions = { ...conditions, active: withoutDependents(conditions.active.filter((c) => c.condition !== 'unconscious')) };
      condition = { kind: 'removed', note: 'Recuperou PV' };
    }
    notes.push('Recuperou PV: contagem zerada');
  }
  const deathChanged = JSON.stringify(deathSaves) !== JSON.stringify(character.deathSaves);
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('characters', character.id, 'hp'), value: result.state }, ...warded];
  if (condition || zeroHpExhaustion) {
    ops.push({ op: 'replace', path: toPointer('characters', character.id, 'conditions'), value: conditions });
  }
  if (condition) {
    ops.push(
      ctx.appendChat({
        kind: 'condition_changed',
        ...ctx.entryBase(playerId),
        target: { characterId: character.id },
        targetName: character.name,
        change: { kind: condition.kind, condition: 'unconscious' },
        ...(revealWith ? { revealWith } : {}),
        notes: [condition.note],
      }),
    );
  }
  if (zeroHpExhaustion) {
    ops.push(
      ctx.appendChat({
        kind: 'condition_changed',
        ...ctx.entryBase(playerId),
        target: { characterId: character.id },
        targetName: character.name,
        change: { kind: 'exhaustion', from: zeroHpExhaustion.from, to: zeroHpExhaustion.to },
        ...(revealWith ? { revealWith } : {}),
        notes: [
          'Regra da mesa: caiu a 0 PV (+1 Exaustão)',
          ...(zeroHpExhaustion.to >= MAX_EXHAUSTION_LEVEL ? [`Exaustão ${MAX_EXHAUSTION_LEVEL}: ${character.name} morre (SRD)`] : []),
        ],
      }),
    );
  }
  if (deathChanged) {
    ops.push({ op: 'replace', path: toPointer('characters', character.id, 'deathSaves'), value: deathSaves });
    if (log && notes.length > 0) ops.push(deathStateEntry(ctx, playerId, character, change.kind === 'damage' ? 'damage' : 'healing', deathSaves, notes, revealWith));
  }
  // Concentração: Inconsciente ou morto encerra; senão, dano pede a salvaguarda de Constituição.
  let concentration = character.concentration;
  const broken = concentrationBreaks(ctx, playerId, character, conditions, deathSaves, revealWith);
  if (broken.length > 0) {
    ops.push(...broken);
    concentration = null;
  } else if (concentration && change.kind === 'damage' && Math.trunc(change.amount) > 0) {
    const kept = concentrationSave(ctx, playerId, character, sheet, concentration, Math.trunc(change.amount));
    ops.push(...kept.ops);
    if (!kept.kept) concentration = null;
  }
  // Dano interrompe o descanso de quem o sofre.
  if (change.kind === 'damage' && Math.trunc(change.amount) > 0) ops.push(...ctx.leaveRest(playerId, character, 'Sofreu dano: o descanso não vale'));
  // Caiu a 0 sem morrer, com um uso à mão (Relentless Endurance): espera a decisão até a próxima mudança de PV (nota 0089).
  ops.push(...zeroHpWait(ctx, character, sheet, change.kind === 'damage' && result.droppedToZero && !deathSaves.dead, zeroHpExhaustion ? zeroHpExhaustion.to - zeroHpExhaustion.from : 0));
  return { ops, result, after: { ...character, hp: result.state, conditions, deathSaves, concentration } };
}

/** Passa a se concentrar numa magia da ficha que exige Concentração; a anterior termina. */
export function concentrate(ctx: SessionContext, playerId: string, role: Role, characterId: string, spellId: string, fromItem = false, castingId?: string, advantage = false): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, characterId);
  if (character.deathSaves.dead) throw violation(`${character.name} está morto`);
  if (effectiveConditions(character.conditions.active.map((c) => c.condition)).has('incapacitated')) throw violation(`${character.name} está Incapacitado`);
  ctx.requireCanCastNow(character);
  // Pelo item, a magia não precisa estar na ficha (nota 0075).
  if (!fromItem && !sheet.spellcasting.concentration.includes(spellId)) throw violation('Esta magia não está na ficha ou não exige Concentração');
  if (castingId === undefined && character.concentration?.spellId === spellId) throw violation(`${character.name} já está concentrado nesta magia`);
  const name = (ctx.deps.spell(spellId)?.name ?? spellId).slice(0, 100);
  return [
    ...(character.concentration ? endConcentration(ctx, playerId, character, 'replaced') : []),
    { op: 'replace', path: toPointer('characters', character.id, 'concentration'), value: { spellId, name, ...(castingId !== undefined ? { castingId } : {}), ...(advantage ? { advantage: true } : {}) } },
    ctx.appendChat({ kind: 'concentration', ...ctx.entryBase(playerId), characterId: character.id, characterName: character.name, spellName: name, event: 'started', notes: [] }),
  ];
}

export function endConcentration(
  ctx: SessionContext,
  playerId: string,
  character: SessionCharacter,
  reason: Exclude<Extract<ChatEntry, { kind: 'concentration' }>['reason'], undefined>,
  notes: string[] = [],
  revealWith?: string,
): PatchOp[] {
  if (!character.concentration) return [];
  const { spellId, name, castingId } = character.concentration;
  const base = ctx.entryBase(playerId);
  return [
    { op: 'replace', path: toPointer('characters', character.id, 'concentration'), value: null },
    ctx.appendChat({
      kind: 'concentration',
      ...base,
      ...(revealWith ? { revealWith } : {}),
      characterId: character.id,
      characterName: character.name,
      spellName: character.concentration.name,
      event: 'ended',
      reason,
      notes,
    }),
    // As condições que a magia pôs caem junto (Hold Person, nota 0058).
    ...liftSpellConditions(ctx, playerId, { characterId: character.id, spellId, ...(castingId !== undefined ? { castingId } : {}) }, name, character.conditions, revealWith ? base.id : undefined),
  ];
}

/** A Concentração termina se o personagem morreu ou está Incapacitado (ou com o que o inclui). */
export function concentrationBreaks(ctx: SessionContext, playerId: string, character: SessionCharacter, conditions: ConditionState, deathSaves: DeathSaveState, revealWith?: string): PatchOp[] {
  if (!character.concentration) return [];
  // As condições novas (a mesma ação pode tê-las mudado) valem para o que cai junto com a magia.
  const current = { ...character, conditions };
  if (deathSaves.dead) return endConcentration(ctx, playerId, current, 'dead', [], revealWith);
  if (effectiveConditions(conditions.active.map((c) => c.condition)).has('incapacitated')) return endConcentration(ctx, playerId, current, 'incapacitated', [], revealWith);
  return [];
}

/**
 * Dano num personagem concentrado: salvaguarda de Constituição pela ficha,
 * com o contexto de Concentração (Eldritch Mind), CD = o maior entre 10 e
 * metade do dano, até 30. `keep_concentration` (Relentless Hunter) dispensa.
 */
export function concentrationSave(
  ctx: SessionContext,
  playerId: string,
  character: SessionCharacter,
  sheet: DerivedSheet,
  concentration: NonNullable<SessionCharacter['concentration']>,
  damage: number,
): { ops: PatchOp[]; kept: boolean } {
  const base = { ...ctx.entryBase(playerId), characterId: character.id, characterName: character.name, spellName: concentration.name };
  if (sheet.spellcasting.keepConcentration.includes(concentration.spellId)) {
    return { ops: [ctx.appendChat({ kind: 'concentration', ...base, event: 'kept', notes: ['O dano não quebra a Concentração nesta magia'] })], kept: true };
  }
  const dc = concentrationDc(damage);
  // Extended Spell: Vantagem para manter esta Concentração (nota 0109).
  const baseRoll = sheetD20(sheet, { kind: 'save', ability: 'con' }, concentration.advantage ? { advantage: true } : {}, { concentration: true });
  if (!baseRoll) return { ops: [], kept: true };
  const { roll, ops: advantageOps } = singleTest(ctx, character, baseRoll);
  const result = rollD20({ ...roll.input, dc }, ctx.deps.rng);
  const success = result.success === true;
  const ops: PatchOp[] = [
    ...advantageOps,
    ctx.appendChat({
      kind: 'concentration_save',
      ...base,
      dc,
      mode: roll.input.mode,
      dice: result.dice,
      ...modifierDiceFields(result.steps),
      ...recordedSheetDiceTerms(result, roll.input.mode),
      natural: result.natural,
      modifier: roll.input.modifier,
      total: result.total,
      success,
      advantage: roll.advantage,
      disadvantage: roll.disadvantage,
      notes: [...(concentration.advantage ? ['Extended Spell: Vantagem'] : []), ...d20StepNotes(result.steps), ...roll.reminders].slice(0, 50),
    }),
  ];
  if (success) return { ops, kept: true };
  // Com um dado de inspiração à mão, a perda espera o dono (nota 0080).
  if (canInspire(character, sheet, 'save', result, false, 'con')) {
    ops.push(
      pendingInspiration(ctx, {
        characterId: character.id,
        characterName: character.name,
        label: `Concentração: ${concentration.name}`.slice(0, 100),
        dc,
        roll: { mode: roll.input.mode, dice: result.dice, natural: result.natural, modifier: roll.input.modifier, total: result.total, notes: d20StepNotes(result.steps).slice(0, 50) },
        wait: { kind: 'concentration', entryId: base.id, spellId: concentration.spellId, ...(concentration.castingId !== undefined ? { castingId: concentration.castingId } : {}) },
      }),
    );
    return { ops, kept: true };
  }
  ops.push(...endConcentration(ctx, playerId, character, 'failed_save', [], base.id));
  return { ops, kept: false };
}
