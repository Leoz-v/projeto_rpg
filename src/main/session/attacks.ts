import { mapEffectFor } from './map-effects';
import { recordedDiceTerms, withRecordedDamageTerms } from './damage-playback';
import { tokenEquipmentRollEffects } from './token-block';
import { type NpcWeaponAttack, type Ability, DAMAGE_NAME, type D20RollResult, type DerivedSheet, type AttackRider, type ChosenRider, chosenRiderProblems, ridersOnHit, sneakAttackAllowed, applyDamage, attackedByEffects, attacksPerAction, lightAttackDamageBonus, attackedConditions, type AttacksAgainst, cleaveDamageBonus, creatureAttacksAgainst, creatureD20, type CreatureType, type Condition, CONDITION_NAME, creatureSaveBonus, creatureSaveContributions, criticalDamageBonus, type CriticalHitRule, criticalRuleNote, d20Mode, d20StepNotes, damageNotes, type DamageType, type Defenses, grazeDamage, type HitPointResult, type ImposedConditions, type Swallow, MASTERY_NAME, masteryOutcome, nextTurnRound, resolveAttack, resolveSave, rollActionDamage, type RollAgainst, type Rng, rollD20, rollWeaponDamage, saveDamage, sheetD20, type SheetD20, type TargetDamage, targetDamage, TIMED_MASTERY_UNTIL, timedMastery, timedMasteryNote, toppleDc, underwaterAttack } from 'rules-engine';
import { recordedSheetDiceTerms, mergedModifierDice, modifierDiceFields, type ModifierDice } from './d20-playback';
import { mirrorImage, sanctuaryBroken, sanctuaryCheck } from './spell-defenses';
import { damagePenaltyOf, hitRetaliation, monsterExtraDamage, retaliationNotes, withDamagePenalty, createDamagePenaltyLog } from './spell-modifiers';
import { drainOnDamage } from './restoration';
import { damageSourceFor } from './damage-events';
import { type ChatEntry, type Combat, type DamageProposal, type TimedEffect, type IntentData, type PatchOp, type PendingSave, type Role, type SessionCharacter, type SessionState, type SharedDieFlick, type Token, sameCaster, toPointer, type Visibility } from '../../shared/protocol';
import { type SessionContext, violation, notAllowed } from './context';
import { timedEffectEntry } from './combat';
import { singleTest, transferredAdvantage } from './roll-advantage';
import { sheetToken } from '../../shared/roll-interruption';
import { storedElements } from './elemental-interception';
import { damageEndsConditions } from './conditions';
import { ConditionLedger, imposeFromAction } from './spell-effects';
import { addPendingSave } from './legendary';
import { canInspire, inspirableHolder, pendingAttack, pendingInspiration } from './inspiration';
import { useRiderOption } from './features';
import { changeCharges } from './item-charges';
import { changeResource } from './resources';
import { criticalRuleFor, flankingForAttack } from './homebrew-rules';
import { changeSpellSlot } from './spell-slots';
import { hasLegendaryResistance, spendMonsterUse } from './monsters';
import { changeCharacterHp } from './vitality';
import { pendingDamage, proposalOp } from './proposals';
import { withTimedResistance } from './damage-reactions';
import { areaWards } from './area-wards';
import { characterAurasOnToken } from './character-auras';
import { type IncomingAttack, monsterTraitAttacksAgainst, monsterTraitRoll } from './monster-traits';
import { contactOnHit, damageMonster, worthProposing } from './monster-damage';
import { recordTurnDamage, splitOffer } from './monster-summons';
import { checkSwallow, swallowOne } from './monster-actions';
import { countAttack } from './turn-attacks';
import { curseFromMonster, laughterOnDamage } from './afflictions';
import { repeatSavesOnDamage } from './repeat-saves';
import { afterDamageRiders, displacementSuppressed, suppressOnDamage } from './item-wonders';
import { travelDeclared } from './travel';
import { swims } from './hazards';
import { requireCombatTargets } from './combat-targets';

/** Rolagens da ficha, ataques, maestrias, salvaguardas forçadas e aplicação de dano (Fase 4). Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

/** Teste d20 a partir da ficha: modificador, Vantagem/Desvantagem e regras do d20 vêm do motor; o dado, do RNG do Host. */
export function prepareSheetD20(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'roll.d20'>) {
  const requested = data.target.kind === 'tool' && (data.target.instanceId !== undefined || data.target.ability !== undefined || data.target.skill !== undefined) ? data.target : undefined;
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId, requested);
  // O ritmo da viagem nos testes de perícia de quem viaja (nota 0134).
  const skill = data.target.kind === 'skill' || data.target.kind === 'tool' ? data.target.skill : undefined;
  const travel = skill === undefined ? {} : travelDeclared(ctx, character.id, skill);
  const roll = sheetD20(sheet, data.target, { advantage: data.advantage, disadvantage: data.disadvantage, ...travel });
  if (!roll) throw violation(data.target.kind === 'tool' ? 'Esta ferramenta não está na ficha' : 'Este ataque não está na ficha (a arma precisa estar equipada)');
  return { character, sheet, roll };
}

export function rollFromSheet(
  ctx: SessionContext, playerId: string, role: Role, data: IntentData<'roll.d20'>,
): Extract<ChatEntry, { kind: 'd20_roll' }> {
  const { character, sheet, roll: base } = prepareSheetD20(ctx, playerId, role, data);
  const roll = data.target.kind === 'death_save' ? base : transferredAdvantage(ctx, sheetToken(ctx.current, character.id)?.id, base);
  const result = rollD20(roll.input, ctx.deps.rng);
  const { target } = data;
  const attack = target.kind === 'attack' ? sheet.attacks.find((a) => a.instanceId === target.instanceId) : undefined;
  const tool = target.kind === 'tool' ? sheet.toolChecks.find((t) => t.toolId === target.toolId && t.instanceId === target.instanceId) : undefined;
  const label = attack?.name ?? tool?.name;
  return {
    kind: 'd20_roll',
    ...ctx.entryBase(playerId),
    characterId: character.id,
    characterName: character.name,
    target: data.target,
    ...(label ? { label: label.slice(0, 100) } : {}),
    visibility: data.visibility,
    mode: roll.input.mode,
    dice: result.dice,
    ...recordedSheetDiceTerms(result, roll.input.mode),
    ...modifierDiceFields(result.steps),
    natural: result.natural,
    modifier: roll.input.modifier,
    total: result.total,
    // Crítico e falha crítica só existem na jogada de ataque (o 20 e o 1 da Salvaguarda contra a Morte valem no `death_save`, nota 0044).
    critical: target.kind === 'attack' && result.critical,
    fumble: target.kind === 'attack' && result.fumble,
    parts: roll.parts.map((p) => ({ label: p.label.slice(0, 200), value: p.value })),
    advantage: roll.advantage,
    disadvantage: roll.disadvantage,
    notes: d20StepNotes(result.steps),
    reminders: roll.reminders,
  };
}

export function prepareSheetDamage(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'roll.damage'>) {
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId);
  const attack = sheet.attacks.find((a) => a.instanceId === data.instanceId);
  if (!attack) throw violation('Este ataque não está na ficha (a arma precisa estar equipada)');
  return { character, attack };
}

/** Dano de uma arma equipada (crítico dobra os dados, Versatile com as duas mãos). */
export function rollDamage(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'roll.damage'>, sheetLaunch?: SharedDieFlick): ChatEntry {
  const { character, attack } = prepareSheetDamage(ctx, playerId, role, data);
  const result = rollWeaponDamage(attack, { critical: data.critical, criticalRule: criticalRuleFor(ctx, false), versatile: data.versatile }, ctx.deps.rng);
  return {
    kind: 'damage_roll',
    ...ctx.entryBase(playerId),
    ...(sheetLaunch ? { sheetLaunch } : {}),
    characterId: character.id,
    characterName: character.name,
    label: attack.name.slice(0, 100),
    visibility: data.visibility,
    critical: data.critical === true,
    groups: result.groups.map((g) => ({ dice: g.dice, type: g.type, ...(g.source ? { source: g.source } : {}), rolls: g.rolls, total: g.total, ...recordedDiceTerms(g.dice, g.rolls) })),
    bonus: result.bonus,
    total: result.total,
    ...(result.dieMinimum ? { dieMinimum: result.dieMinimum } : {}),
  };
}

export function proposalOf(ctx: SessionContext, proposalId: string): SessionState['proposals'][string] {
  const proposal = ctx.current.proposals[proposalId];
  if (!proposal) throw violation('Proposta de dano não encontrada (já aplicada ou descartada)');
  return proposal;
}

/** CA e defesas de um token alvo: as da ficha do personagem ligado, ou as do bloco do monstro. */
export function targetOf(ctx: SessionContext, token: Token): { ac: number; defenses: Defenses; reminders: string[] } {
  if (token.characterId !== null) {
    const character = ctx.current.characters[token.characterId];
    const sheet = character ? ctx.deps.characterSheet(character) : undefined;
    if (!sheet) throw violation('O personagem do alvo ainda não tem ficha');
    return { ac: sheet.ac.total, defenses: withTimedResistance(ctx, token, sheet.defenses), reminders: areaWards(ctx, token).reminders };
  }
  const block = ctx.creatureOf(token);
  if (!block) throw violation('O alvo não tem CA conhecida (não é personagem nem monstro do compêndio)');
  return { ac: block.ac, defenses: withTimedResistance(ctx, token, block.defenses), reminders: [...block.reminders, ...areaWards(ctx, token).reminders] };
}

/**
 * A defesa do alvo contra este ataque (nota 0116): a CA a mais e a
 * Resistência a todo o dano contra o alcance (Arrow-Catching Shield, Shield of
 * Missile Attraction; `weapon`: o ataque é com arma) e se o Acerto Crítico vira
 * acerto normal (Adamantine Armor).
 */
export function withDefenseAgainst<T extends { ac: number; defenses: Defenses; reminders: string[] }>(
  ctx: SessionContext,
  token: Token,
  base: T,
  range: 'melee' | 'ranged' | undefined,
  weapon: boolean,
): T & { critImmune: boolean } {
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  const sheet = character ? ctx.deps.characterSheet(character) : undefined;
  if (!sheet) return { ...base, critImmune: false };
  const matching = range === undefined ? [] : sheet.defenseAgainst.filter((d) => d.range === range && (!d.weaponOnly || weapon));
  const ac = base.ac + matching.reduce((sum, d) => sum + d.ac, 0);
  const resisting = matching.find((d) => d.resistance);
  const all = Object.keys(DAMAGE_NAME) as DamageType[];
  const defenses = resisting
    ? { ...base.defenses, resistances: [...base.defenses.resistances, ...all.filter((t) => !base.defenses.resistances.some((r) => r.damageType === t)).map((damageType) => ({ damageType, sources: [resisting.source] }))] }
    : base.defenses;
  const notes = matching.map((d) => `${d.source.name}: ${[...(d.ac > 0 ? [`+${d.ac} na CA`] : []), ...(d.resistance ? ['Resistência ao dano'] : [])].join(', ')} contra ataques ${range === 'ranged' ? 'à distância' : 'corpo a corpo'}`);
  return { ...base, ac, defenses, reminders: [...base.reminders, ...notes], critImmune: sheet.critImmunity };
}

/** As marcas que o personagem pôs neste token (Quivering Palm, o inimigo jurado do Oathbow; nota 0117), pelo id sem o número. */
export function marksOn(ctx: SessionContext, characterId: string, target: Token): string[] {
  const marks = ctx.current.characters[characterId]?.marks ?? {};
  return Object.entries(marks).flatMap(([key, mark]) => (mark.tokenId === target.id ? [key.replace(/_\d+$/, '')] : []));
}

/** O que pesa num ataque além da ficha do atacante: as condições do alvo e os efeitos de maestria do combate. */
export interface AttackCircumstances {
  advantage: string[];
  disadvantage: string[];
  reminders: string[];
  /** Condições do alvo que tornam o acerto crítico (Paralisado, Inconsciente a até 5 ft). */
  autoCritical: string[];
  /** Efeitos temporários gastos neste ataque (Sap, Vex). */
  used: Set<string>;
  /** O alvo não deixa o ataque ter Vantagem (Elusive; nota 0086). */
  noAdvantage: string[];
  /** O ataque erra sozinho (Greater Magic Resistance; nota 0093). */
  miss: string[];
  /** Bônus no d20 (Sundering Blow: +5; nota 0105). */
  bonus: { label: string; value: number }[];
}

/** `attacks_against` que pesam no token: da ficha do personagem ligado, ou dos efeitos de magia e dos traços do monstro (nota 0093). */
function attacksAgainst(ctx: SessionContext, token: Token, attack: IncomingAttack | undefined): { list: AttacksAgainst[]; reminders: string[] } {
  const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
  // O Cloak of Displacement parado (nota 0147): depois do dano, até o início do próximo turno, ou com Deslocamento 0.
  const active = (list: readonly AttacksAgainst[]): AttacksAgainst[] => (list.some((a) => a.suppressible) && displacementSuppressed(ctx, token) ? list.filter((a) => !a.suppressible) : [...list]);
  if (character) return { list: active(ctx.deps.characterSheet(character)?.attacksAgainst ?? []), reminders: [] };
  const traits = monsterTraitAttacksAgainst(ctx, token, attack);
  return { list: active([...creatureAttacksAgainst(token.spellEffects), ...traits.list]), reminders: traits.reminders };
}

/** Tipo de criatura do token: o do bloco, ou Humanoide (as espécies do SRD); `undefined` fora do mapa ou sem bloco. */
export function creatureTypeOf(ctx: SessionContext, token: Token | undefined): CreatureType | undefined {
  if (!token) return undefined;
  if (token.characterId !== null) return 'humanoid';
  return ctx.blockOf(token)?.type;
}

/**
 * Condições do alvo (Vantagem contra Impedido, Caído pela distância, crítico
 * automático contra Paralisado a até 5 ft) e efeitos temporários das
 * maestrias: Sap pesa no próximo ataque do alvo; Vex ajuda o próximo do
 * atacante contra ele. Os dois se gastam no ataque.
 */
export function attackCircumstances(
  ctx: SessionContext,
  attackerToken: Token | undefined,
  target: Token,
  spent: ReadonlySet<string> = new Set(),
  /** O ataque que chega, para os traços do alvo (Greater Magic Resistance só contra magia; nota 0093). */
  attack?: IncomingAttack,
): AttackCircumstances {
  const against = attackedConditions(ctx.conditionsOf(target).conditions, ctx.distanceBetween(attackerToken, target));
  const list = attacksAgainst(ctx, target, attack);
  const effects = attackedByEffects(list.list, creatureTypeOf(ctx, attackerToken));
  const result: AttackCircumstances = {
    advantage: [...against.advantage.map((s) => s.name), ...effects.advantage],
    disadvantage: [...against.disadvantage.map((s) => s.name), ...effects.disadvantage],
    reminders: [...against.reminders, ...effects.reminders, ...list.reminders],
    autoCritical: against.autoCritical.map((s) => s.name),
    used: new Set(),
    noAdvantage: effects.noAdvantage,
    miss: effects.miss,
    bonus: [],
  };
  const flanking = flankingForAttack(ctx, attackerToken, target, attack?.range);
  if (flanking.advantage !== undefined) result.advantage.push(flanking.advantage);
  if (flanking.bonus !== undefined) result.bonus.push(flanking.bonus);
  const combat = ctx.current.combat;
  if (combat && attackerToken) {
    // `spent`: já gastos por um ataque anterior da mesma ação (os raios do Scorching Ray).
    for (const effect of combat.effects.filter((e) => !spent.has(e.id))) {
      const source = ctx.current.tokens[effect.sourceTokenId]?.name ?? 'Token removido';
      if ((effect.kind === 'sap' || effect.kind === 'enfeebled') && effect.targetTokenId === attackerToken.id) {
        // Sap, e o sucesso no Ray of Enfeeblement (nota 0142): Desvantagem no próximo ataque.
        result.disadvantage.push(`${effect.kind === 'sap' ? 'Sap' : 'Ray of Enfeeblement'} (${source})`);
        result.used.add(effect.id);
      } else if (effect.kind === 'vex' && effect.sourceTokenId === attackerToken.id && effect.targetTokenId === target.id) {
        result.advantage.push('Vex');
        result.used.add(effect.id);
      } else if (effect.kind === 'stunning' && effect.targetTokenId === target.id) {
        // O sucesso do Stunning Strike: o próximo ataque de qualquer um contra o alvo (nota 0083).
        result.advantage.push(`Stunning Strike (${source})`);
        result.used.add(effect.id);
      } else if (effect.kind === 'studied' && effect.sourceTokenId === attackerToken.id && effect.targetTokenId === target.id) {
        // Studied Attacks: errou antes, o próximo contra ele tem Vantagem (nota 0105).
        result.advantage.push('Studied Attacks');
        result.used.add(effect.id);
      } else if (effect.kind === 'roll_advantage' && effect.targetTokenId === attackerToken.id) {
        result.advantage.push('Vantagem transferida');
        result.used.add(effect.id);
      } else if (effect.kind === 'steady' && effect.sourceTokenId === attackerToken.id) {
        // Steady Aim: o próximo ataque de quem usou, contra qualquer alvo.
        result.advantage.push('Steady Aim');
        result.used.add(effect.id);
      } else if (effect.kind === 'defended' && effect.sourceTokenId === target.id && effect.targetTokenId === attackerToken.id) {
        // Multiattack Defense: quem acertou o alvo neste turno ataca de novo com Desvantagem (nota 0106); não se gasta.
        result.disadvantage.push('Multiattack Defense');
      } else if (effect.kind === 'sundering' && effect.targetTokenId === target.id && effect.sourceTokenId !== attackerToken.id) {
        // Sundering Blow: o próximo ataque de outra criatura contra o alvo ganha +5.
        result.bonus.push({ label: `Sundering Blow (${source})`, value: SUNDERING_BONUS });
        result.used.add(effect.id);
      }
    }
  }
  return result;
}

/** O d20 do atacante com as circunstâncias do alvo e do combate (Vantagem e Desvantagem se anulam). */
export function withCircumstances(d20: SheetD20, around: AttackCircumstances): SheetD20 {
  const sources = [...d20.advantage, ...around.advantage];
  // Elusive: nenhuma Vantagem vale contra o alvo; as anuladas vão para o lembrete.
  const blocked = around.noAdvantage.length > 0 && sources.length > 0;
  const advantage = blocked ? [] : sources;
  const disadvantage = [...d20.disadvantage, ...around.disadvantage];
  const reminders = [...d20.reminders, ...around.reminders, ...(blocked ? [`${around.noAdvantage.join(', ')}: sem Vantagem (${sources.join(', ')})`] : [])];
  const bonus = around.bonus.reduce((sum, b) => sum + b.value, 0);
  return {
    ...d20,
    input: { ...d20.input, modifier: d20.input.modifier + bonus, mode: d20Mode(advantage.length > 0, disadvantage.length > 0) },
    parts: [...d20.parts, ...around.bonus],
    advantage,
    disadvantage,
    reminders,
  };
}

/** O dano extra do conjurador contra o alvo: as marcas dele no alvo e os efeitos nele mesmo que dependem da distância. */
export function targetDamageOf(ctx: SessionContext, caster: { characterId: string } | { tokenId: string }, attackerToken: Token | undefined, target: Token): ReturnType<typeof targetDamage> {
  const onTarget = target.characterId !== null ? (ctx.current.characters[target.characterId]?.adjustments ?? []) : target.spellEffects;
  return targetDamage(
    onTarget.filter((a) => a.spell !== undefined && sameCaster(a.spell, { ...caster, spellId: a.spell.spellId })),
    'characterId' in caster ? (ctx.current.characters[caster.characterId]?.adjustments ?? []) : (ctx.current.tokens[caster.tokenId]?.spellEffects ?? []),
    ctx.distanceBetween(attackerToken, target),
  );
}

/** Rola o dano extra (dobrado no crítico), um grupo por fonte. */
export function rollTargetDamage(ctx: SessionContext, damage: readonly TargetDamage[], critical: boolean, criticalRule: CriticalHitRule = 'srd'): ReturnType<typeof rollActionDamage> {
  return damage.flatMap((d) => rollActionDamage([{ dice: d.dice, type: d.type }], critical, ctx.deps.rng, criticalRule).map((g) => ({ ...g, source: d.source.slice(0, 100) })));
}

/** Nota do crítico que veio da condição do alvo, não do 20 natural. */
export function autoCriticalNotes(result: { critical: boolean; roll: { critical: boolean } }, autoCritical: readonly string[]): string[] {
  return result.critical && !result.roll.critical ? [`Acerto Crítico: alvo ${autoCritical.join(', ')} a até 5 ft`] : [];
}

type UsedRider = NonNullable<Combat['usedRiders']>[number];

/** O uso do Savage Attacker no turno, anotado com os danos extras (nota 0086). */
const DAMAGE_TWICE = 'damage_twice';

interface RiderUse {
  riders: readonly AttackRider[];
  chosen: readonly ChosenRider[];
  /** Os de uma vez por turno já usados neste turno. */
  used: ReadonlySet<string>;
  /** Os usos deste turno, de todos (os de turnos passados caem). */
  currentUses: UsedRider[];
  /** Anota o uso; ausente fora do combate, onde não há turnos. */
  mark?: ((riderId: string) => UsedRider) | undefined;
  /** O que cada um gasta, se acertar. */
  costs: Map<string, PatchOp[]>;
}

/** Confere o dano extra marcado antes de rolar: o que já foi usado no turno e se há o que gastar. O gasto só vale no acerto. */
function riderUse(ctx: SessionContext, playerId: string, role: Role, use: { characterId: string; instanceId: string; riders: readonly AttackRider[]; chosen: readonly ChosenRider[] }): RiderUse {
  const { characterId, riders, chosen } = use;
  const { combat } = ctx.current;
  const turnTokenId = combat?.combatants[combat.turn]?.tokenId;
  // "Uma vez por turno" só com o personagem no combate (decisão do usuário, nota 0077).
  const fighting = combat && turnTokenId !== undefined && combat.combatants.some((c) => ctx.current.tokens[c.tokenId]?.characterId === characterId) ? { round: combat.round, turnTokenId } : undefined;
  const currentUses = fighting ? (combat?.usedRiders ?? []).filter((u) => u.round === fighting.round && u.turnTokenId === fighting.turnTokenId) : [];
  const used = new Set(currentUses.filter((u) => u.characterId === characterId).map((u) => u.riderId));
  const [problem] = chosenRiderProblems(riders, chosen, used);
  if (problem !== undefined) throw violation(problem);
  const costs = new Map<string, PatchOp[]>();
  for (const { id } of chosen) {
    const cost = riders.find((r) => r.id === id)?.cost;
    if (!cost) continue;
    if (cost.kind === 'resource') costs.set(id, changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId, resourceId: cost.resourceId } }));
    else if (cost.kind === 'pact_slot') costs.set(id, changeSpellSlot(ctx, playerId, role, { kind: 'spell_slot.spend', data: { characterId, slot: 'pact' } }));
    else costs.set(id, changeCharges(ctx, playerId, role, { characterId, instanceId: use.instanceId, change: 'spend', amount: cost.amount }));
  }
  return { riders, chosen, used, currentUses, costs, ...(fighting ? { mark: (riderId: string) => ({ characterId, riderId, ...fighting }) } : {}) };
}

/** O alvo já perdeu PV; `undefined` sem PV conhecidos. */
function isInjured(ctx: SessionContext, target: Token): boolean | undefined {
  if (target.characterId !== null) return (ctx.current.characters[target.characterId]?.hp.damage ?? 0) > 0;
  return target.hp ? target.hp.damage > 0 : undefined;
}

/** Um aliado de quem ataca (personagem ou token de jogador) a até 5 ft do alvo, sem estar Incapacitado. */
function allyNear(ctx: SessionContext, attacker: Token | undefined, target: Token): boolean {
  return Object.values(ctx.current.tokens).some((t) => {
    if (t.id === target.id || t.id === attacker?.id || t.mapId !== target.mapId || t.dead) return false;
    if (t.characterId === null && t.ownerIds.length === 0) return false;
    if (attacker && t.characterId !== null && t.characterId === attacker.characterId) return false;
    const distance = ctx.distanceBetween(t, target);
    return distance !== undefined && distance <= 5 && !ctx.conditionsOf(t).conditions.has('incapacitated');
  });
}

/** O bônus do Sundering Blow no próximo ataque de outra criatura contra o alvo (SRD 5.2.1). */
const SUNDERING_BONUS = 5;

/**
 * A Vantagem do personagem contra o alvo (`attack_advantage`; nota 0105): a
 * marca da magia dele no alvo (Precise Hunter) e o alvo Agarrado por ele
 * (Grappler). Sem saber quem agarrou, lembrete. `studied`: ele tem o Studied
 * Attacks (o erro deixa a Vantagem no próximo).
 */
/** O alvo tem o efeito da magia `spellId` conjurada pelo personagem (a marca do Hunter's Mark; notas 0105 e 0106). */
export function hasMark(ctx: SessionContext, characterId: string, target: Token, spellId: string): boolean {
  const marks = target.characterId !== null ? (ctx.current.characters[target.characterId]?.adjustments ?? []) : target.spellEffects;
  return marks.some((m) => m.spell?.spellId === spellId && sameCaster(m.spell, { characterId, spellId }));
}

function attackAdvantages(ctx: SessionContext, characterId: string, sheet: DerivedSheet, attackerToken: Token | undefined, target: Token, instanceId?: string): { advantage: string[]; reminders: string[]; studied: boolean } {
  const advantage: string[] = [];
  const reminders: string[] = [];
  const conditions = target.characterId !== null ? (ctx.current.characters[target.characterId]?.conditions.active ?? []) : target.conditions.active;
  for (const a of sheet.attackAdvantages) {
    const { against } = a;
    // Só com a arma que concede (Oathbow; nota 0117).
    if (a.instanceId !== undefined && a.instanceId !== instanceId) continue;
    if ('marked' in against) {
      if (marksOn(ctx, characterId, target).includes(against.marked)) advantage.push(a.name);
    } else if ('markedBy' in against) {
      if (hasMark(ctx, characterId, target, against.markedBy)) advantage.push(a.name);
    } else if ('grappledByYou' in against) {
      const grappled = conditions.find((c) => c.condition === 'grappled');
      if (!grappled) continue;
      if (grappled.by === undefined) reminders.push(`${a.name}: Vantagem se foi você quem agarrou ${target.name}`);
      else if (grappled.by === attackerToken?.id) advantage.push(a.name);
    }
  }
  return { advantage, reminders, studied: sheet.attackAdvantages.some((a) => 'missed' in a.against) };
}

/** A nota do Overcome Defenses: as Resistências ignoradas nos tipos do dano do ataque (nota 0106). */
function ignoredNote(ignored: readonly DamageType[], dealt: readonly DamageType[], targetName: string): string[] {
  const types = ignored.filter((t) => dealt.includes(t));
  return types.length > 0 ? [`Ignora a Resistência de ${targetName} (${types.map((t) => DAMAGE_NAME[t]).join(', ')})`] : [];
}

/** O efeito do Multiattack Defense no alvo que foi acertado, até o fim do turno da vez (nota 0106). */
function hitDefenseEffect(ctx: SessionContext, combat: Combat, attackerToken: Token, target: Token): TimedEffect | undefined {
  const character = target.characterId !== null ? ctx.current.characters[target.characterId] : undefined;
  const turnTokenId = combat.combatants[combat.turn]?.tokenId;
  if (!character || turnTokenId === undefined || attackerToken.id === target.id || ctx.deps.characterSheet(character)?.hitDefense !== true) return undefined;
  return { id: ctx.deps.newId(), kind: 'defended', sourceTokenId: target.id, targetTokenId: attackerToken.id, until: { at: 'turn_end', tokenId: turnTokenId, round: combat.round } };
}

/** Studied Attacks (nota 0105): o efeito do combate até o fim do próximo turno de quem atacou, ou a nota para a mesa fora dele. */
function studiedEffect(ctx: SessionContext, combat: Combat | null, attackerToken: Token | undefined, attackerIndex: number, target: Token): { effect?: TimedEffect; note?: string } {
  if (!combat || !attackerToken || attackerIndex < 0) return { note: `Studied Attacks: Vantagem no próximo ataque contra ${target.name} até o fim do seu próximo turno (fora do combate, fica com a mesa)` };
  return {
    effect: { id: ctx.deps.newId(), kind: 'studied', sourceTokenId: attackerToken.id, targetTokenId: target.id, until: { at: 'turn_end', tokenId: attackerToken.id, round: nextTurnRound(combat, attackerIndex) } },
    note: `Studied Attacks: Vantagem no próximo ataque contra ${target.name}`,
  };
}

/**
 * Ataque contra um token: o Host rola contra a CA do alvo e, no acerto,
 * rola o dano e aplica as defesas do alvo com o motor. O dano vira uma
 * proposta: só muda os PV quando o mestre aplica (override manual).
 */
/**
 * O dano extra de um 20 natural que acerta: o valor do atributo, do tipo do
 * dano do ataque (Overwhelming Strike; nota 0112).
 */
export function natural20Groups(ctx: SessionContext, characterId: string, natural: number, groups: readonly { type: DamageType }[]): ReturnType<typeof rollActionDamage> {
  const character = ctx.current.characters[characterId];
  const extra = character && natural === 20 ? ctx.deps.characterSheet(character)?.natural20Damage : undefined;
  const type = groups[0]?.type;
  if (!extra || type === undefined || extra.amount <= 0) return [];
  return [{ dice: String(extra.amount), type, source: extra.name, rolls: [], total: extra.amount }];
}

type AttackDiceTerms = Extract<ChatEntry, { kind: 'attack_roll' }>['diceTerms'];

export function prepareCharacterWeapon(
  ctx: SessionContext, playerId: string, role: Role,
  attacker: { characterId: string; instanceId: string }, data: IntentData<'attack.make'>,
) {
  const { character, sheet } = ctx.sheetOf(playerId, role, attacker.characterId);
  const { instanceId } = attacker;
  const attack = sheet.attacks.find(a => a.instanceId === instanceId);
  const roll = sheetD20(sheet, { kind: 'attack', instanceId }, { advantage: data.advantage, disadvantage: data.disadvantage });
  if (!attack || !roll) throw violation('Este ataque não está na ficha (a arma precisa estar equipada)');
  const use = data.use ?? 'attack';
  if (use === 'light' && !attack.light) throw violation('O ataque extra é de uma arma Light');
  const pactType = data.damageType;
  if (pactType !== undefined && attack.damageTypes?.includes(pactType) !== true) throw violation('Este ataque não causa esse tipo de dano');
  const swap = data.mastery;
  if (swap !== undefined && attack.mastery?.available !== true) throw violation('Só troca a maestria de uma arma cuja maestria você usa');
  if (swap !== undefined && !sheet.masterySwap.includes(swap)) throw violation(`${character.name} não troca a maestria por ${MASTERY_NAME[swap]}`);
  return { character, sheet, instanceId, attack, roll, use, pactType, swap };
}

export function makeAttack(
  ctx: SessionContext,
  playerId: string,
  role: Role,
  data: IntentData<'attack.make'>,
  cleaveOf?: string,
  /** O ataque que esperou a inspiração (nota 0079): o d20 já rolado, com as notas da rolagem. */
  resume?: { roll: D20RollResult; notes: string[]; modifierDice?: ModifierDice; diceTerms?: AttackDiceTerms; /** Acerta mesmo errando (Peerless Aim; nota 0105). */ hit?: boolean },
  /** O ataque de uma magia com a arma (True Strike; nota 0143): a parte da magia, na entrada. */
  spellOf?: { entryId: string; part: number },
  /** Ação de arma derivada exclusivamente pelo Host após validar o inventário do NPC. */
  npcWeapon?: { action: NpcWeaponAttack; disadvantages: string[]; costs: PatchOp[]; notes: string[]; /** O item e a arma em que ele se baseia, para o efeito no mapa. */ weaponIds?: (string | undefined)[] },
  sheetLaunch?: SharedDieFlick,
): PatchOp[] {
  requireCombatTargets(ctx, playerId, role, [data.targetTokenId], data.attacker);
  if (resume) return rollAttack(ctx, playerId, role, data, cleaveOf, resume, spellOf, npcWeapon, sheetLaunch);
  const target = ctx.token(data.targetTokenId);
  const attacker = 'tokenId' in data.attacker ? ctx.current.tokens[data.attacker.tokenId] : characterTokenOn(ctx, data.attacker.characterId, target.mapId);
  // Sanctuary (nota 0141): quem ataca a criatura protegida faz a salvaguarda; quem está protegido e ataca perde a proteção.
  const sanctuary = sanctuaryCheck(ctx, playerId, attacker, target, data.visibility);
  if (!sanctuary.passed) return sanctuary.ops;
  return ctx.inSequence([...sanctuary.ops, ...sanctuaryBroken(ctx, playerId, attacker)], [() => rollAttack(ctx, playerId, role, data, cleaveOf, undefined, spellOf, npcWeapon, sheetLaunch)]);
}

/** O token do personagem no mapa, se houver. */
const characterTokenOn = (ctx: SessionContext, characterId: string, mapId: string): Token | undefined =>
  Object.values(ctx.current.tokens).find((t) => t.characterId === characterId && t.mapId === mapId);

function rollAttack(
  ctx: SessionContext,
  playerId: string,
  role: Role,
  data: IntentData<'attack.make'>,
  cleaveOf?: string,
  resume?: { roll: D20RollResult; notes: string[]; modifierDice?: ModifierDice; diceTerms?: AttackDiceTerms; hit?: boolean },
  spellOf?: { entryId: string; part: number },
  npcWeapon?: { action: NpcWeaponAttack; disadvantages: string[]; costs: PatchOp[]; notes: string[]; /** O item e a arma em que ele se baseia, para o efeito no mapa. */ weaponIds?: (string | undefined)[] },
  sheetLaunch?: SharedDieFlick,
): PatchOp[] {
  const target = ctx.token(data.targetTokenId);
  const declared = { advantage: data.advantage, disadvantage: data.disadvantage };
  let attackerName: string;
  let label: string;
  let d20: SheetD20;
  let rollDamage: (critical: boolean, hit: boolean, natural: number) => { groups: ReturnType<typeof rollActionDamage>; bonus: number };
  /** Token do atacante (para a distância até o alvo), se estiver no mapa. */
  let attackerToken: Token | undefined;
  /** A ação do monstro que ataca, para a maldição do acerto (nota 0137). */
  let monsterAction: { token: Token; id: string; name: string } | undefined;
  /** Condições que o acerto da ação impõe (nota 0065). */
  let onHit: { imposes: ImposedConditions[]; actor: Token } | undefined;
  /** Uso gasto da ação do monstro, se ela é limitada. */
  let useOps: PatchOp[] = [];
  /** Dano extra condicional da arma (nota 0077). */
  let riders: RiderUse | undefined;
  /** Personagem que pode somar um dado de inspiração se errar (nota 0079). */
  let inspirable: { character: SessionCharacter; sheet: DerivedSheet; instanceId: string } | undefined;
  /** Savage Attacker (nota 0086): os dois totais dos dados da arma, se rolou duas vezes. */
  let savage: (NonNullable<ReturnType<typeof rollWeaponDamage>['twice']> & { name: string; type: DamageType; oncePerTurn: boolean }) | undefined;
  /** Arma da ficha: o que a maestria dela permite depois do resultado. */
  let weapon: { ref: { characterId: string; instanceId: string }; mapEffect: { mapEffect?: string }; swapped?: string; mastery: (hit: boolean, damaged: boolean) => ReturnType<typeof masteryOutcome> | undefined } | undefined;
  /** O dano extra que abre mão da Vantagem (Brutal Strike; nota 0105). */
  const forgo: string[] = [];
  /** Os tipos do dano do personagem que ignoram a Resistência do alvo (Overcome Defenses; nota 0106). */
  let ignoreResistance: readonly DamageType[] = [];
  /** A Vantagem do personagem contra o alvo (Precise Hunter, Grappler) e se ele tem o Studied Attacks (nota 0105). */
  let advantageAgainst: ((target: Token) => ReturnType<typeof attackAdvantages>) | undefined;

  /** O ataque, para os traços do alvo e do monstro que ataca (nota 0093). */
  let incoming: IncomingAttack | undefined;
  /** A arma do ataque, para debaixo d'água (nota 0136): corpo a corpo ou à distância, o tipo do dano e o alcance normal. */
  let weaponUnderwater: { kind: 'melee' | 'ranged'; damageType?: DamageType | undefined; normalRange?: number | undefined } | undefined;
  /** Os ataques do turno do personagem (nota 0104). */
  let counted: ReturnType<typeof countAttack> = { notes: [], reminders: [] };
  /** Lembretes do dano extra que o Host não aplica no monstro (nota 0143). */
  const extraNotes: string[] = [];

  const critRule = criticalRuleFor(ctx, !('characterId' in data.attacker));
  const critNote = criticalRuleNote(critRule);

  if ('characterId' in data.attacker) {
    const { character, sheet, instanceId, attack, roll, use, pactType, swap } = prepareCharacterWeapon(ctx, playerId, role, data.attacker, data);
    const carried = character.inventory.items.find((entry) => entry.instanceId === instanceId);
    // Conta na hora do d20; o ataque que esperou a inspiração e o segundo do Cleave já contaram ou não contam.
    if (!resume && cleaveOf === undefined) counted = countAttack(ctx, character, use, attacksPerAction(sheet.attackAction, attack));
    d20 = roll;
    incoming = { kind: attack.kind, range: attack.kind };
    weaponUnderwater = { kind: attack.kind, damageType: pactType ?? attack.damage.type, normalRange: attack.range?.normal };
    attackerToken = Object.values(ctx.current.tokens).find((t) => t.characterId === character.id && t.mapId === target.mapId);
    attackerName = character.name;
    label = attack.name;
    inspirable = { character, sheet, instanceId };
    riders = riderUse(ctx, playerId, role, { characterId: character.id, instanceId, riders: attack.riders, chosen: data.riders ?? [] });
    // Brutal Strike: só com o estado do Reckless Attack, e abre mão da Vantagem (nota 0105).
    for (const { id } of riders.chosen) {
      const rider = attack.riders.find((r) => r.id === id);
      if (!rider?.forgoAdvantage) continue;
      const needed = rider.requiresUse;
      if (needed !== undefined && !character.adjustments.some((a) => a.feature?.id === needed)) {
        throw violation(`${rider.name}: só com ${sheet.featureUses.find((f) => f.id === needed)?.name ?? needed} ativo`);
      }
      forgo.push(rider.name);
    }
    ignoreResistance = sheet.ignoreResistance;
    const own = attackerToken;
    advantageAgainst = (token) => attackAdvantages(ctx, character.id, sheet, own, token, instanceId);
    const abilityModifier = sheet.abilities[attack.ability].modifier;
    const twice = attack.damageTwice;
    // "Uma vez por turno" pelos usos do turno no combate, como o dano extra (nota 0077).
    const twiceNow = twice !== undefined && !(twice.oncePerTurn && riders.used.has(DAMAGE_TWICE));
    rollDamage = (critical) => {
      const rolled = rollWeaponDamage(attack, { critical, criticalRule: critRule, twice: twiceNow }, ctx.deps.rng);
      if (twice && rolled.twice) savage = { name: twice.source.name, type: pactType ?? attack.damage.type, ...rolled.twice, oncePerTurn: twice.oncePerTurn };
      // O tipo do pacto troca o da arma, no primeiro grupo (os dados da arma).
      const groups = pactType === undefined ? rolled.groups : rolled.groups.map((g, i) => (i === 0 ? { ...g, type: pactType } : g));
      // Cleave e o ataque extra da Light: sem o modificador de atributo, a menos que seja negativo (a Light o mantém com Two-Weapon Fighting).
      const baseBonus =
        cleaveOf !== undefined
          ? cleaveDamageBonus(attack.damage.bonus.total, abilityModifier)
          : use === 'light'
            ? lightAttackDamageBonus(attack.damage.bonus.total, abilityModifier, sheet.attackAction.twoWeaponFighting)
            : attack.damage.bonus.total;
      const bonus = criticalDamageBonus(baseBonus, critical, critRule);
      return { groups, bonus };
    };
    weapon = {
      ref: { characterId: character.id, instanceId },
      // O item da ficha e, sem efeito próprio, a arma em que ele se baseia.
      mapEffect: mapEffectFor(ctx, 'weapon', carried?.itemId, carried?.baseItemId),
      ...(swap !== undefined && attack.mastery ? { swapped: `Tactical Master: ${MASTERY_NAME[swap]} no lugar de ${MASTERY_NAME[attack.mastery.property]}` } : {}),
      mastery: (hit, damaged) =>
        attack.mastery?.available === true
          ? masteryOutcome({
              property: swap ?? attack.mastery.property,
              hit,
              damaged,
              abilityModifier,
              proficiencyBonus: sheet.proficiencyBonus,
              damageType: attack.damage.type,
              targetSize: target.size,
              fromCleave: cleaveOf !== undefined,
            })
          : undefined,
    };
  } else {
    if (data.riders !== undefined && data.riders.length > 0) throw violation('Só as armas da ficha têm dano extra à escolha');
    if (data.use !== undefined || data.damageType !== undefined || data.mastery !== undefined) throw violation('Só os ataques de personagem dizem de onde vêm, o tipo de dano e a maestria');
    const token = ctx.token(data.attacker.tokenId);
    if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
    // O personagem em outra forma ataca com o bloco dela (nota 0121).
    const form = token.characterId !== null ? ctx.current.characters[token.characterId]?.form : undefined;
    const creature = form ? ctx.deps.creature(form.monsterId) : ctx.blockOf(token);
    const actionId = data.attacker.actionId;
    const action = npcWeapon?.action ?? creature?.actions.find((a) => a.id === actionId);
    if (!creature || action?.kind !== 'attack') throw violation('Ação de ataque não encontrada no bloco do monstro');
    useOps = npcWeapon ? npcWeapon.costs : form ? [] : spendMonsterUse(ctx, token, action.id);
    monsterAction = form || npcWeapon ? undefined : { token, id: action.id, name: action.name };
    onHit = action.imposes.length > 0 ? { imposes: action.imposes, actor: token } : undefined;
    // Bônus do bloco, com a Exaustão, as condições do monstro (Envenenado, Caído…) e os traços (Pack Tactics; nota 0093).
    incoming = action.attackKind !== 'melee_or_ranged' ? { kind: action.attackKind, range: action.attackKind } : undefined;
    const roll = { kind: 'attack', ...(action.attackKind !== 'melee_or_ranged' ? { attackKind: action.attackKind } : {}) } as const;
    d20 = creatureD20({ label: 'Bônus de ataque', modifier: action.toHit }, ctx.conditionsOf(token), roll, declared, [...token.spellEffects, ...tokenEquipmentRollEffects(creature, token, id => ctx.deps.item(id), npcWeapon ? 'weapon' : 'other')], monsterTraitRoll(ctx, token, roll, { attack: incoming, target }));
    attackerToken = token;
    // Corpo a corpo ou à distância: a de arremesso, pela distância até o alvo (além do alcance, à distância).
    const distance = ctx.distanceBetween(token, target);
    const kind = action.attackKind === 'melee_or_ranged' ? (distance !== undefined && distance > (action.reach ?? 5) ? 'ranged' : 'melee') : action.attackKind;
    weaponUnderwater = { kind, damageType: action.damage[0]?.type, normalRange: action.range };
    attackerName = token.name;
    label = action.name;
    // O dano extra dos efeitos de magia nas ações de ataque (Enlarge; nota 0143).
    const bonusDamage = monsterExtraDamage(ctx, token, action.damage[0]?.type);
    extraNotes.push(...bonusDamage.reminders);
    rollDamage = (critical) => ({ groups: [...rollActionDamage(action.damage, critical, ctx.deps.rng, critRule), ...rollTargetDamage(ctx, bonusDamage.damage, critical, critRule)], bonus: 0 });
  }
  // A defesa contra o alcance do ataque, que é com arma (ou a ação do monstro; nota 0116).
  const targetDefenses = withDefenseAgainst(ctx, target, targetOf(ctx, target), incoming?.range, true);
  const ignored = targetDefenses.defenses.resistances.filter((r) => ignoreResistance.includes(r.damageType));
  const defender =
    ignored.length > 0
      ? { ...targetDefenses, defenses: { ...targetDefenses.defenses, resistances: targetDefenses.defenses.resistances.filter((r) => !ignoreResistance.includes(r.damageType)) } }
      : targetDefenses;
  const around = attackCircumstances(ctx, attackerToken, target, new Set(), incoming ?? { kind: weaponUnderwater.kind, range: weaponUnderwater.kind });
  if (npcWeapon) around.disadvantage.push(...npcWeapon.disadvantages);
  // Debaixo d'água (nota 0136): a arma de quem está submerso.
  if (attackerToken?.underwater) {
    const wet = underwaterAttack({ ...weaponUnderwater, swims: swims(ctx, attackerToken), distanceFeet: ctx.distanceBetween(attackerToken, target) });
    if (wet.disadvantage !== undefined) around.disadvantage.push(wet.disadvantage);
    if (wet.miss !== undefined) around.miss.push(wet.miss);
  }
  const used = around.used;
  const stored = storedElements(ctx, attackerToken, incoming?.range ?? weaponUnderwater.kind, used);
  // Dano extra de quem conjurou contra este alvo (Hex, Hunter's Mark; nota 0063).
  const extra = targetDamageOf(ctx, 'characterId' in data.attacker ? { characterId: data.attacker.characterId } : { tokenId: data.attacker.tokenId }, attackerToken, target);
  const baseDamage = rollDamage;
  const riderTarget = { type: creatureTypeOf(ctx, target), injured: isInjured(ctx, target), marks: 'characterId' in data.attacker ? marksOn(ctx, data.attacker.characterId, target) : [] };
  /** O que entrou no acerto, com os lembretes. */
  let onHitRiders: ReturnType<typeof ridersOnHit> = { applied: [], reminders: [] };
  rollDamage = (critical, hit, natural) => {
    const rolled = baseDamage(critical, hit, natural);
    if (riders) onHitRiders = ridersOnHit(riders.riders, riders.chosen, { target: riderTarget, natural, used: riders.used });
    // Sem os dados trocados pelas opções (Cunning Strike; nota 0085); trocados todos, o dano extra não rola.
    const riderDamage = onHitRiders.applied.flatMap((a) => (a.dice === '0' ? [] : [{ dice: a.dice, type: a.type, source: a.rider.name }]));
    const groups = [...rolled.groups, ...rollTargetDamage(ctx, [...extra.damage, ...riderDamage, ...(hit ? stored : [])], critical, critRule)];
    return { ...rolled, groups: hit && 'characterId' in data.attacker ? [...groups, ...natural20Groups(ctx, data.attacker.characterId, natural, groups)] : groups };
  };
  // Ray of Enfeeblement (nota 0142): −1d8 no dano dos ataques de quem falhou; Reduce (nota 0143): −1d4, mínimo 1.
  const penaltyLog = createDamagePenaltyLog();
  rollDamage = withDamagePenalty(ctx, damagePenaltyOf(ctx, attackerToken, { weapon: true }), rollDamage, penaltyLog);
  around.reminders.push(...extra.reminders, ...extraNotes);
  const against = advantageAgainst?.(target);
  if (against) {
    around.advantage.push(...against.advantage);
    around.reminders.push(...against.reminders);
  }
  d20 = withCircumstances(d20, around);
  if (forgo.length > 0) {
    // Brutal Strike: sem nenhuma Vantagem, e não com Desvantagem.
    if (d20.disadvantage.length > 0) throw violation(`${forgo.join(', ')}: não num ataque com Desvantagem (${d20.disadvantage.join(', ')})`);
    d20 = {
      ...d20,
      input: { ...d20.input, mode: 'normal' },
      advantage: [],
      reminders: [...d20.reminders, ...(d20.advantage.length > 0 ? [`${forgo.join(', ')}: sem a Vantagem (${d20.advantage.join(', ')})`] : [])],
    };
  }
  const rolled = resume?.roll ?? rollD20(d20.input, ctx.deps.rng);
  // Errou com algo à mão que mude o resultado: o resto espera quem atacou decidir (notas 0079 e 0087; o 1 natural, só o Stroke of Luck). Só ataques públicos contra tokens visíveis.
  const missed = !rolled.critical && (rolled.fumble || rolled.total < defender.ac);
  if (!resume && inspirable && missed && data.visibility === 'public' && !target.hidden && canInspire(inspirable.character, inspirable.sheet, 'attack', rolled)) {
    return [
      ...(ctx.current.combat && ctx.current.combat.effects.some(e => e.kind === 'roll_advantage' && used.has(e.id))
        ? [ctx.replaceCombat({ ...ctx.current.combat, effects: ctx.current.combat.effects.filter(e => e.kind !== 'roll_advantage' || !used.has(e.id)) })] : []),
      pendingAttack(ctx, {
        authorId: playerId,
        role,
        ...(sheetLaunch ? { sheetLaunch } : {}),
        characterId: inspirable.character.id,
        characterName: inspirable.character.name,
        instanceId: inspirable.instanceId,
        label: label.slice(0, 100),
        targetTokenId: target.id,
        targetName: target.name,
        ...(data.advantage !== undefined ? { advantage: data.advantage } : {}),
        ...(data.disadvantage !== undefined ? { disadvantage: data.disadvantage } : {}),
        ...(data.riders ? { riders: data.riders } : {}),
        ...(cleaveOf !== undefined ? { cleaveOf } : {}),
        ...(data.use !== undefined ? { use: data.use } : {}),
        ...(data.damageType !== undefined ? { damageType: data.damageType } : {}),
        ...(data.mastery !== undefined ? { mastery: data.mastery } : {}),
        ...(spellOf ? { spellOf } : {}),
        roll: { mode: d20.input.mode, dice: rolled.dice, natural: rolled.natural, die: rolled.die, total: rolled.total,
          ...modifierDiceFields(rolled.steps), ...recordedSheetDiceTerms(rolled, d20.input.mode), notes: d20StepNotes(rolled.steps).slice(0, 50) },
      }),
    ];
  }
  let result = resolveAttack(
    { d20: d20.input, targetAc: defender.ac, rollDamage, defenses: defender.defenses, autoCritical: around.autoCritical.length > 0, rolled, autoMiss: around.miss.length > 0, autoHit: resume?.hit === true, noCritical: defender.critImmune },
    ctx.deps.rng,
  );
  // Mirror Image (nota 0141): o acerto pode ir para uma duplicata.
  const mirror = result.hit ? mirrorImage(ctx, playerId, attackerToken, target) : undefined;
  if (mirror?.diverted) result = { roll: result.roll, hit: false, critical: false };
  if (result.hit) for (const charge of stored) used.add(charge.id);
  const autoCriticalNote = [...autoCriticalNotes(result, around.autoCritical), ...around.miss.map((m) => `Erra sozinho: ${m}`)];
  const sneakWarning =
    onHitRiders.applied.some((a) => a.rider.sneak) &&
    !sneakAttackAllowed({ mode: d20.input.mode, hasDisadvantage: d20.disadvantage.length > 0, allyNearTarget: allyNear(ctx, attackerToken, target) })
      ? ['Sneak Attack sem Vantagem nem aliado a até 5 ft do alvo (ou com Desvantagem): confiram']
      : [];
  const combat = ctx.current.combat;
  const damaged = (result.damage?.applied.total ?? 0) > 0;
  let mastery = weapon?.mastery(result.hit, damaged);
  // Com combate e o atacante nele, Sap, Vex e Slow viram efeitos temporários de verdade (até o próximo turno do atacante).
  const attackerId = attackerToken?.id;
  const attackerIndex = combat && attackerId !== undefined ? combat.combatants.findIndex((c) => c.tokenId === attackerId) : -1;
  const timed = mastery && combat && attackerToken && attackerIndex >= 0 ? timedMastery(mastery.property, result.hit, damaged) : undefined;
  let effects = combat ? combat.effects.filter((e) => !used.has(e.id)) : [];
  const started: TimedEffect[] = [];
  if (timed && combat && attackerToken && mastery) {
    const effect: TimedEffect = {
      id: ctx.deps.newId(),
      kind: timed,
      sourceTokenId: attackerToken.id,
      targetTokenId: target.id,
      until: { at: TIMED_MASTERY_UNTIL[timed], tokenId: attackerToken.id, round: nextTurnRound(combat, attackerIndex) },
    };
    // Slow não acumula: o novo substitui o anterior no mesmo alvo.
    if (timed === 'slow') effects = effects.filter((e) => !(e.kind === 'slow' && e.targetTokenId === target.id));
    effects = [...effects, effect];
    started.push(effect);
    mastery = { ...mastery, notes: [timedMasteryNote(timed, attackerName, target.name)] };
  }
  // Studied Attacks: errou, o próximo ataque contra o alvo tem Vantagem até o fim do próximo turno de quem atacou (nota 0105).
  const studied = !result.hit && against?.studied === true ? studiedEffect(ctx, combat, attackerToken, attackerIndex, target) : undefined;
  if (studied?.effect && combat) {
    const { effect } = studied;
    effects = [...effects.filter((e) => !(e.kind === 'studied' && e.sourceTokenId === effect.sourceTokenId && e.targetTokenId === target.id)), effect];
    started.push(effect);
  }
  // Multiattack Defense: quem acertou tem Desvantagem nos outros ataques contra o alvo neste turno (nota 0106).
  const defended = result.hit && combat && attackerToken ? hitDefenseEffect(ctx, combat, attackerToken, target) : undefined;
  if (defended && !effects.some((e) => e.kind === 'defended' && e.sourceTokenId === target.id && e.targetTokenId === defended.targetTokenId)) {
    effects = [...effects, defended];
    started.push(defended);
  }
  const imposed = onHit && result.hit ? imposeFromAction(ctx, playerId, onHit.imposes, onHit.actor, target, `${label} (${attackerName})`) : { ops: [], notes: [] };
  const entryId = ctx.deps.newId();
  // Os traços do alvo atingido: o dano em quem acerta (Corrosive Form; nota 0094).
  // Holy Aura (nota 0142): o alcance do ataque, também o do monstro corpo a corpo ou à distância.
  const range = incoming?.range ?? weaponUnderwater.kind;
  const retaliationReminders = result.hit ? retaliationNotes(ctx, target, attackerToken, range) : [];
  const contact = result.hit ? contactOnHit(ctx, playerId, target, attackerToken, incoming?.range, { entryId, visibility: data.visibility }) : { ops: [], reminders: [] };
  const ops: PatchOp[] = [];
  let damage: Extract<ChatEntry, { kind: 'attack_roll' }>['damage'];
  if (result.damage && result.damage.groups.length > 0) {
    const proposalId = ctx.deps.newId();
    damage = {
      groups: result.damage.groups.map(withRecordedDamageTerms),
      ...(penaltyLog.rolls.length ? { penaltyRolls: penaltyLog.rolls } : {}),
      ...(savage && savage.discardedRolls.length > 0 && savage.discardedRolls.length <= 200
        ? { discardedWeaponRoll: { type: savage.type, rolls: savage.discardedRolls, ...recordedDiceTerms(result.damage.groups[0]?.dice, savage.discardedRolls, true) } }
        : {}),
      bonus: result.damage.bonus,
      total: result.damage.applied.total,
      defenses: damageNotes(result.damage.applied),
      proposalId,
    };
    ops.push(proposalOp(proposalId, entryId, target, result.damage.applied));
  }
  const entry: ChatEntry = {
    kind: 'attack_roll',
    ...(sheetLaunch ? { sheetLaunch } : {}),
    id: entryId,
    at: ctx.deps.now(),
    authorId: playerId,
    attackerName,
    ...(attackerToken ? { attackerTokenId: attackerToken.id } : {}),
    ...(incoming?.range ? { range: incoming.range } : {}),
    label: label.slice(0, 100),
    targetTokenId: target.id,
    targetName: target.name,
    visibility: data.visibility,
    mode: d20.input.mode,
    dice: result.roll.dice,
    ...mergedModifierDice(resume?.modifierDice, modifierDiceFields(result.roll.steps).modifierDice),
    ...(resume ? (resume.diceTerms ? { diceTerms: resume.diceTerms } : {}) : recordedSheetDiceTerms(result.roll, d20.input.mode)),
    natural: result.roll.natural,
    modifier: d20.input.modifier,
    total: result.roll.total,
    critical: result.critical,
    fumble: result.roll.fumble,
    advantage: d20.advantage,
    disadvantage: d20.disadvantage,
    notes: [
      ...counted.notes,
      ...(npcWeapon?.notes ?? []),
      ...(resume?.notes ?? []),
      ...d20StepNotes(result.roll.steps),
      ...autoCriticalNote,
      ...(result.critical && critNote !== undefined ? [critNote] : []),
      ...(weapon?.swapped !== undefined ? [weapon.swapped] : []),
      ...ignoredNote(ignored.map((r) => r.damageType), result.damage?.groups.map((g) => g.type) ?? [], target.name),
      ...(studied?.note !== undefined ? [studied.note] : []),
      ...imposed.notes.map((n) => `No acerto: ${n}`),
      ...sneakWarning,
      ...(mirror?.notes ?? []),
      ...(result.damage ? penaltyLog.notes : []),
      ...(savage ? [`${savage.name}: dados da arma rolados duas vezes (${String(savage.kept)} e ${String(savage.discarded)}), fica o ${String(savage.kept)}`] : []),
    ].slice(0, 50),
    reminders: [...counted.reminders, ...d20.reminders, ...defender.reminders, ...onHitRiders.reminders, ...contact.reminders, ...retaliationReminders].slice(0, 50),
    hit: result.hit,
    ...(mirror?.dice ? { mirrorDice: mirror.dice } : {}),
    ...(damage ? { damage } : {}),
    ...(weapon ? { weapon: weapon.ref, ...weapon.mapEffect } : mapEffectFor(ctx, 'weapon', ...(npcWeapon?.weaponIds ?? []))),
    ...(mastery && (mastery.action || mastery.notes.length > 0)
      ? { mastery: { property: mastery.property, ...(mastery.action ? { action: mastery.action } : {}), notes: mastery.notes } }
      : {}),
    ...(cleaveOf !== undefined ? { masteryOf: cleaveOf } : {}),
    ...(spellOf ? { spellOf } : {}),
  };
  const usedNow = riders
    ? [...onHitRiders.applied.flatMap((a) => (a.rider.oncePerTurn && riders.mark ? [riders.mark(a.rider.id)] : [])), ...(savage?.oncePerTurn && riders.mark ? [riders.mark(DAMAGE_TWICE)] : [])]
    : [];
  const turnAttacks = counted.turnAttacks;
  const combatOps: PatchOp[] =
    combat && (used.size > 0 || started.length > 0 || usedNow.length > 0 || turnAttacks)
      ? [
          ...started.map((e) => ctx.appendChat(timedEffectEntry(ctx, playerId, 'started', e))),
          ctx.replaceCombat({ ...combat, effects, ...(usedNow.length > 0 ? { usedRiders: [...(riders?.currentUses ?? []), ...usedNow] } : {}), ...(turnAttacks ? { turnAttacks } : {}) }),
        ]
      : [];
  const riderCosts = onHitRiders.applied.flatMap((a) => riders?.costs.get(a.rider.id) ?? []);
  // As opções do dano extra agem no alvo depois do dano (Cunning Strike; nota 0085).
  // O veneno da arma é entregue uma vez (nota 0127): o ajuste que o dá sai no acerto.
  // O ajuste de um ataque sai com ele, acerte ou erre (True Strike; nota 0143).
  const delivered = inspirable ? spentAdjustments(inspirable, result.hit ? onHitRiders.applied.filter((a) => a.rider.consumed === true).map((a) => a.rider.id) : []) : [];
  const done = [ctx.appendChat(entry), ...ops, ...contact.ops, ...combatOps, ...imposed.ops, ...useOps, ...riderCosts, ...delivered, ...(mirror?.ops ?? [])];
  // As opções do dano extra agem no alvo depois do dano, uma depois da outra (Cunning Strike; nota 0085).
  // A maldição do acerto do monstro (Rotting Fist, Cursed Touch, Restless Touch; nota 0137), depois do resto.
  const curse = monsterAction && result.hit ? monsterAction : undefined;
  // Holy Aura (nota 0142): quem acertou corpo a corpo salva contra Cego, depois do resto.
  const retaliate = result.hit
    ? [() => hitRetaliation(ctx, playerId, ctx.current.tokens[target.id] ?? target, attackerToken ? ctx.current.tokens[attackerToken.id] : undefined, range, data.visibility)]
    : [];
  if (curse) return ctx.inSequence(done, [() => curseFromMonster(ctx, playerId, curse.token, curse.id, ctx.current.tokens[target.id] ?? target, `${curse.name} (${curse.token.name})`), ...retaliate]);
  const characterId = inspirable?.character.id;
  if (characterId === undefined) return retaliate.length > 0 ? ctx.inSequence(done, retaliate) : done;
  const options = onHitRiders.applied.flatMap((a) => [
    ...a.options.map((option) => () => useRiderOption(ctx, playerId, { characterId, riderName: a.rider.name, targetTokenId: target.id, entryId }, option)),
    // A salvaguarda no acerto do dano extra (Staff of Withering, Sword of Wounding; nota 0117).
    ...(a.rider.onHit && result.hit
      ? [() => useRiderOption(ctx, playerId, { characterId, riderName: a.rider.name, targetTokenId: target.id, entryId }, { id: `${a.rider.id}_hit`, name: 'acerto', dice: 0, available: true, parts: a.rider.onHit ?? [], source: a.rider.source })]
      : []),
  ]);
  return options.length > 0 || retaliate.length > 0 ? ctx.inSequence(done, [...options, ...retaliate]) : done;
}

/**
 * Usa a ação de seguimento da maestria de um `attack_roll` (uma vez por
 * ataque): Cleave ataca um segundo alvo, Graze causa o modificador de dano
 * no erro, Topple força a salvaguarda de Constituição contra Caído. A ficha
 * é recalculada: a arma precisa continuar equipada e com a maestria.
 */
export function useMastery(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'mastery.use'>): PatchOp[] {
  const entry = ctx.current.chat.find((e) => e.id === data.entryId);
  if (entry?.kind !== 'attack_roll') throw violation('Ataque não encontrado no chat');
  if (role !== 'gm' && entry.authorId !== playerId) throw notAllowed('Só quem fez o ataque (ou o mestre) usa a maestria');
  const action = entry.mastery?.action;
  if (!entry.weapon || !entry.mastery || !action) throw violation('Este ataque não tem maestria para usar');
  if (ctx.current.chat.some((e) => 'masteryOf' in e && e.masteryOf === entry.id) || Object.values(ctx.current.pendingAttacks).some((p) => p.cleaveOf === entry.id)) {
    throw violation('A maestria deste ataque já foi usada');
  }
  if (action !== 'cleave' && (data.targetTokenId !== undefined || data.advantage !== undefined || data.disadvantage !== undefined)) {
    throw violation('Alvo e Vantagem/Desvantagem só valem no Cleave');
  }
  const { character, sheet } = ctx.sheetOf(playerId, role, entry.weapon.characterId);
  const instanceId = entry.weapon.instanceId;
  const attack = sheet.attacks.find((a) => a.instanceId === instanceId);
  if (attack?.mastery?.available !== true || attack.mastery.property !== entry.mastery.property) throw violation('A arma não está mais equipada com esta maestria');
  const abilityModifier = sheet.abilities[attack.ability].modifier;
  const name = MASTERY_NAME[entry.mastery.property];

  if (action === 'cleave') {
    if (data.targetTokenId === undefined) throw violation('Escolha o segundo alvo do Cleave');
    if (data.targetTokenId === entry.targetTokenId) throw violation('O Cleave precisa de outra criatura');
    return makeAttack(ctx, 
      playerId,
      role,
      {
        attacker: entry.weapon,
        targetTokenId: data.targetTokenId,
        ...(data.advantage !== undefined ? { advantage: data.advantage } : {}),
        ...(data.disadvantage !== undefined ? { disadvantage: data.disadvantage } : {}),
        visibility: entry.visibility,
      },
      entry.id,
    );
  }

  const target = ctx.token(entry.targetTokenId);
  if (action === 'graze') {
    const amount = grazeDamage(abilityModifier);
    if (amount === 0) throw violation('Sem dano do Graze: o modificador de atributo não é positivo');
    const defender = targetOf(ctx, target);
    const applied = applyDamage(defender.defenses, [{ amount, type: attack.damage.type }], ctx.deps.rng);
    const base = ctx.entryBase(playerId);
    const proposalId = worthProposing(ctx, target, applied) ? ctx.deps.newId() : undefined;
    return [
      ctx.appendChat({
        kind: 'mastery_damage',
        ...base,
        masteryOf: entry.id,
        property: 'graze',
        attackerName: character.name,
        label: attack.name.slice(0, 100),
        targetTokenId: target.id,
        targetName: target.name,
        visibility: entry.visibility,
        damageType: attack.damage.type,
        amount,
        total: applied.total,
        defenses: [...damageNotes(applied), ...defender.reminders].slice(0, 50),
        ...(proposalId ? { proposalId } : {}),
      }),
      ...(proposalId
        ? [proposalOp(proposalId, base.id, target, applied)]
        : []),
    ];
  }

  // Topple: salvaguarda de Constituição contra Caído, sem dano.
  const dc = toppleDc(abilityModifier, sheet.proficiencyBonus);
  const { roll: save, ops: advantageOps } = singleTest(ctx, target, saveOf(ctx, target, 'con', { condition: 'prone' }));
  const result = resolveSave({ d20: save.input, dc, damage: [], onSuccess: 'none', defenses: save.defenses }, ctx.deps.rng);
  const immune = save.defenses.conditionImmunities.some((c) => c.condition === 'prone');
  const conditionNotes = result.success ? [] : [immune ? `Imune a ${CONDITION_NAME.prone}` : `Na falha: ${CONDITION_NAME.prone}`];
  return [
    ...advantageOps,
    ctx.appendChat({
      kind: 'save_roll',
      ...ctx.entryBase(playerId),
      actorName: character.name,
      label: `${name} (${attack.name})`.slice(0, 100),
      ability: 'con',
      dc,
      onSuccess: 'none',
      visibility: entry.visibility,
      conditions: ['prone'],
      masteryOf: entry.id,
      results: [
        {
          targetTokenId: target.id,
          targetName: target.name,
          mode: save.input.mode,
          dice: result.roll.dice,
          ...recordedSheetDiceTerms(result.roll, save.input.mode),
          ...modifierDiceFields(result.roll.steps),
          natural: result.roll.natural,
          modifier: save.input.modifier,
          total: result.roll.total,
          success: result.success,
          advantage: save.advantage,
          disadvantage: save.disadvantage,
          notes: [...d20StepNotes(result.roll.steps), ...conditionNotes].slice(0, 50),
          reminders: save.reminders.slice(0, 50),
        },
      ],
    }),
  ];
}

/** Aplica o dano proposto (ou o valor do mestre) nos PV do alvo e registra no chat. */
export function applyProposal(ctx: SessionContext, playerId: string, proposalId: string, override: number | undefined): PatchOp[] {
  const proposal = proposalOf(ctx, proposalId);
  const token = ctx.current.tokens[proposal.targetTokenId];
  if (!token) throw violation('O alvo não está mais no mapa');
  const amount = override ?? proposal.amount;
  const base = ctx.entryBase(playerId);
  let result: Pick<HitPointResult, 'absorbed' | 'droppedToZero' | 'massiveDamage' | 'damagedAtZero'>;
  let ops: PatchOp[];
  let traitNotes: string[] = [];
  let split: ReturnType<typeof splitOffer>;
  let turnDamage: DamageProposal['parts'] = [];
  if (token.characterId !== null) {
    const character = ctx.current.characters[token.characterId];
    const sheet = character ? ctx.deps.characterSheet(character) : undefined;
    if (!character || !sheet) throw violation('O personagem do alvo ainda não tem ficha');
    // Dano de um Acerto Crítico com 0 PV conta duas falhas.
    const source = ctx.current.chat.find((e) => e.id === proposal.entryId);
    const critical = source?.kind === 'attack_roll' && source.critical;
    ({ result, ops } = changeCharacterHp(ctx, playerId, character, sheet, { kind: 'damage', amount }, critical, true, false, base.id));
  } else {
    if (!token.hp) throw violation('O alvo não tem PV (defina os PV máximos no painel)');
    // Os traços do monstro que reagem ao dano (absorção, Undead Fortitude, Aversion to Fire; nota 0094).
    const source = ctx.current.chat.find((e) => e.id === proposal.entryId);
    const critical = source?.kind === 'attack_roll' && source.critical;
    const visibility = source && 'visibility' in source ? source.visibility : 'public';
    const damaged = damageMonster(ctx, playerId, { ...token, hp: token.hp }, { parts: proposal.parts, amount, critical, visibility });
    result = { ...damaged, massiveDamage: false };
    ops = damaged.ops;
    traitNotes = damaged.notes;
    // O Split que o dano disparou, para o mestre (nota 0120); o dano por tipo do turno (Loathsome Limbs).
    split = damaged.hp.damage < damaged.hp.max ? splitOffer(ctx, token, token.hp, damaged.hp, proposal.parts) : undefined;
    turnDamage = proposal.parts;
  }
  // Condições que acabam com dano (nota 0082), menos as do mesmo uso que causou este dano (Sear Undead).
  if (amount > 0) {
    const source = ctx.current.chat.find((e) => e.id === proposal.entryId);
    const root = source && 'spellOf' in source && source.spellOf ? source.spellOf.entryId : source?.id;
    ops = [...ops, ...damageEndsConditions(ctx, playerId, token, undefined, root, ops, base.id)];
  }
  const notes = [
    ...(result.absorbed > 0 ? [`${result.absorbed} absorvido(s) pelos PV temporários`] : []),
    ...(result.droppedToZero ? [`${token.name} caiu a 0 PV`] : []),
    ...(result.massiveDamage && token.characterId !== null ? ['Dano massivo: morte instantânea (SRD)'] : []),
    ...(result.damagedAtZero && token.characterId === null ? ['Dano com 0 PV'] : []),
    ...traitNotes,
  ];
  const damageSource = amount > 0 ? damageSourceFor(ctx.current, proposal.entryId, token) : undefined;
  // O registro do dano vem antes das consequências (Inconsciente, falhas, morte).
  const applied: PatchOp[] = [
    { op: 'remove', path: toPointer('proposals', proposalId) },
    ctx.appendChat({
      kind: 'damage_applied',
      ...base,
      targetTokenId: token.id,
      targetName: token.name,
      amount,
      revealWith: proposal.entryId,
      ...(damageSource ? { damageSource } : {}),
      ...(override !== undefined && override !== proposal.amount ? { proposed: proposal.amount } : {}),
      notes,
      ...(split ? { split } : {}),
    }),
    ...ops,
  ];
  // O riso da Cackle Fever (nota 0133): o dano que não seja Psíquico pede a salvaguarda.
  const laughing = token.characterId !== null && amount > 0 ? [() => (ctx.current.tokens[token.id] ? laughterOnDamage(ctx, playerId, ctx.token(token.id), proposal.parts.map((p) => ({ type: p.type, amount: p.amount }))) : [])] : [];
  // Vampiric Touch (nota 0140): quem conjurou recupera metade do dano aplicado.
  const drain = amount > 0 ? [() => drainOnDamage(ctx, playerId, proposal.entryId, amount)] : [];
  // As salvaguardas que se repetem com o dano (Hideous Laughter, Dominate Person; nota 0144).
  const repeating = amount > 0 ? [() => repeatSavesOnDamage(ctx, playerId, token.id)] : [];
  // O Cloak of Displacement para; a Mace of Disruption pede a salvaguarda (nota 0147).
  const items = amount > 0 ? [() => suppressOnDamage(ctx, token.id), () => afterDamageRiders(ctx, playerId, proposal.entryId, token.id)] : [];
  if (turnDamage.length === 0 && laughing.length === 0 && drain.length === 0 && repeating.length === 0 && items.length === 0) return applied;
  return ctx.inSequence(applied, [...laughing, ...(turnDamage.length > 0 ? [() => (ctx.current.tokens[token.id] ? recordTurnDamage(ctx, ctx.token(token.id), turnDamage) : [])] : []), ...drain, ...repeating, ...items]);
}

/**
 * Um efeito com CD contra um ou mais tokens: o dano é rolado uma vez para
 * todos; cada alvo rola a própria salvaguarda (com as Vantagens
 * circunstanciais que batem com `against`); o dano de cada um, depois do
 * sucesso e das defesas, vira uma proposta para o mestre.
 */
export function forceSave(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'save.force'>): PatchOp[] {
  const targets = requireCombatTargets(ctx, playerId, role, data.targetTokenIds, 'tokenId' in data.source ? data.source : undefined);
  let actorName: string;
  let onFail: { imposes: ImposedConditions[]; actor: Token } | undefined;
  /** Na falha, engole (Swallow; nota 0097). */
  let swallowing: { swallow: Swallow; actor: Token } | undefined;
  let useOps: PatchOp[] = [];
  let effect: SaveEffect;
  if ('tokenId' in data.source) {
    const token = ctx.token(data.source.tokenId);
    if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
    const actionId = data.source.actionId;
    const action = ctx.blockOf(token)?.actions.find((a) => a.id === actionId);
    if (action?.kind !== 'save') throw violation('Ação de salvaguarda não encontrada no bloco do monstro');
    actorName = token.name;
    if (action.swallow) {
      checkSwallow(ctx, token, action.swallow, targets);
      swallowing = { swallow: action.swallow, actor: token };
    }
    useOps = spendMonsterUse(ctx, token, action.id);
    if (action.imposes.length > 0) onFail = { imposes: action.imposes, actor: token };
    effect = { name: action.name, ability: action.ability, dc: action.dc, damage: action.damage, onSuccess: action.onSuccess, conditions: action.onFailConditions };
  } else {
    actorName = ctx.current.players[playerId]?.displayName ?? 'Alguém';
    const custom = data.source.custom;
    effect = { ...custom, conditions: custom.conditions ?? [] };
  }
  const against: RollAgainst | undefined = data.against ?? (effect.conditions[0] ? { condition: effect.conditions[0] } : undefined);
  const imposing = onFail;
  const engulfing = swallowing;
  const saves = rollSaves(ctx, playerId, {
    actorName,
    effect,
    targets,
    against,
    visibility: data.visibility,
    // Na falha, as condições do bloco entram direto (nota 0065).
    ...(imposing && 'tokenId' in data.source ? { pending: { impose: { actorTokenId: data.source.tokenId, actionId: data.source.actionId } } } : {}),
    ...(imposing ? { impose: (target: Token, entryId: string) => imposeFromAction(ctx, playerId, imposing.imposes, imposing.actor, target, `${effect.name} (${actorName})`, entryId, { ability: effect.ability, dc: effect.dc }) } : {}),
    ...(engulfing
      ? { impose: (target: Token, entryId: string) => swallowOne(ctx, playerId, new ConditionLedger(ctx), engulfing.actor, effect.name, engulfing.swallow, target, entryId) }
      : {}),
  });
  return [...saves.ops, ...useOps];
}

/** Um efeito com CD que os alvos precisam salvar: a regra comum a `save.force` e às magias (`spell.effect`). */
export interface SaveEffect {
  name: string;
  ability: Ability;
  dc: number;
  damage: { dice: string; type: DamageType }[];
  onSuccess: 'half' | 'none';
  conditions: Condition[];
}

/**
 * Rola o dano uma vez e a salvaguarda de cada alvo, com as defesas dele; o
 * dano de cada um vira proposta para o mestre. Devolve a entrada `save_roll`
 * e as propostas, e quem falhou (para as condições das magias, nota 0058).
 * `declared`: Vantagem ou Desvantagem dos alvos (Charm Person contra quem luta).
 */
export function rollSaves(
  ctx: SessionContext,
  playerId: string,
  options: {
    actorName: string;
    effect: SaveEffect;
    targets: Token[];
    against: RollAgainst | undefined;
    visibility: Visibility;
    spellOf?: { entryId: string; part: number };
    /** Sanctuary: a falha contra o último alvo encerra a parte instantânea. */
    spellOfOnFailure?: { entryId: string; part: number };
    declared?: { advantage?: boolean | undefined; disadvantage?: boolean | undefined };
    /** Condições que entram direto na falha (marcadas com a entrada `entryId`); as notas vão no resultado do alvo. */
    impose?: (target: Token, entryId: string) => { ops: PatchOp[]; notes: string[] };
    /** O que entra na falha, para esperar a Resistência Lendária (nota 0069). */
    pending?: Pick<PendingSave, 'impose' | 'spell' | 'item' | 'form' | 'exhaustion' | 'affliction' | 'counter' | 'repeat'>;
    /** Alvos que não sofrem o dano (Hurl Through Hell: Infernais; nota 0083). */
    skipDamage?: (target: Token) => boolean;
    /** Metamagic (nota 0109): os alvos que passam sozinhos, sem dano (Careful Spell), e o com Desvantagem (Heightened Spell). */
    careful?: ReadonlyMap<string, string>;
    heightened?: string | undefined;
    /** O RNG do dano: o do dano máximo no Overchannel (nota 0110). */
    damageRng?: Rng | undefined;
  },
): { ops: PatchOp[]; failed: Token[]; succeeded: Token[]; entryId: string; consumed: Set<string> } {
  const { actorName, effect, targets, against } = options;
  const combat = ctx.current.combat;
  /** A Staggering Blow gasta na salvaguarda (nota 0105). */
  const consumed = new Set<string>();
  const failed: Token[] = [];
  const succeeded: Token[] = [];
  // A Vantagem ou Desvantagem declarada fica na entrada, para rolar de novo (nota 0091).
  const declared = {
    ...(options.declared?.advantage === true ? { advantage: true as const } : {}),
    ...(options.declared?.disadvantage === true ? { disadvantage: true as const } : {}),
  };
  // Dano rolado uma vez para todos os alvos (SRD 5.2.1, "Damage against Multiple Targets").
  const groups = rollActionDamage(effect.damage, false, options.damageRng ?? ctx.deps.rng);
  const rolled = groups.map((g) => ({ amount: g.total, type: g.type }));
  const entryId = ctx.deps.newId();
  const ops: PatchOp[] = [];

  const results = targets.map((target) => {
    // Staggering Blow: Desvantagem na próxima salvaguarda do alvo (nota 0105).
    const staggering = combat?.effects.find((e) => e.kind === 'staggering' && e.targetTokenId === target.id && !consumed.has(e.id));
    if (staggering) consumed.add(staggering.id);
    const sheetSave = transferredAdvantage(ctx, target.id, saveOf(ctx, target, effect.ability, against, options.declared), consumed);
    const forced = [
      ...(staggering ? [`Staggering Blow (${ctx.current.tokens[staggering.sourceTokenId]?.name ?? 'Token removido'})`] : []),
      ...(options.heightened === target.id ? ['Heightened Spell'] : []),
    ];
    const save = forced.length > 0 ? { ...sheetSave, input: { ...sheetSave.input, mode: d20Mode(sheetSave.advantage.length > 0, true) }, disadvantage: [...sheetSave.disadvantage, ...forced] } : sheetSave;
    const protector = options.careful?.get(target.id);
    const careful = protector !== undefined;
    const skipped = careful || options.skipDamage?.(target) === true;
    const resolved = resolveSave({ d20: save.input, dc: effect.dc, damage: skipped ? [] : rolled, onSuccess: effect.onSuccess, defenses: save.defenses, evasion: save.evasion }, ctx.deps.rng);
    // Careful Spell: passa sozinho, sem o dano.
    const result = careful ? { ...resolved, success: true } : resolved;
    if (result.success) succeeded.push(target);
    // Com Resistência Lendária, as consequências da falha esperam o mestre (nota 0069);
    // com um dado de inspiração à mão, o dono do personagem (nota 0080).
    const legendary = !result.success && hasLegendaryResistance(ctx, target);
    const holder = !result.success && !legendary && options.visibility === 'public' && !target.hidden ? inspirableHolder(ctx, target, result.roll, effect.ability) : undefined;
    const waits = legendary || holder !== undefined;
    if (!result.success && !waits) failed.push(target);
    const immune = new Set(save.defenses.conditionImmunities.map((c) => c.condition));
    const imposed = !result.success && !waits && options.impose ? options.impose(target, entryId) : undefined;
    if (imposed) ops.push(...imposed.ops);
    const conditionNotes = result.success
      ? []
      : waits
        ? [holder ? `Aguardando ${holder.name} decidir se usa a inspiração` : 'Aguardando o mestre']
      : imposed
        ? imposed.notes.map((n) => (n.startsWith('Imune a ') ? n : `Na falha: ${n}`))
        : effect.conditions.map((c) => (immune.has(c) ? `Imune a ${CONDITION_NAME[c]}` : `Na falha: ${CONDITION_NAME[c]}`));
    let damage: { total: number; defenses: string[]; proposalId?: string } | undefined;
    if (result.damage) {
      damage = { total: result.damage.total, defenses: damageNotes(result.damage) };
      if (worthProposing(ctx, target, result.damage)) {
        const proposalId = ctx.deps.newId();
        damage.proposalId = proposalId;
        if (!waits) ops.push(proposalOp(proposalId, entryId, target, result.damage));
      }
    }
    if (waits) {
      const consequences: Omit<PendingSave, 'id'> = {
        entryId,
        targetTokenId: target.id,
        targetName: target.name,
        label: effect.name.slice(0, 100),
        ...(damage?.proposalId !== undefined && result.damage
          ? { damage: pendingDamage(damage.proposalId, result.damage, saveDamage({ damage: rolled, onSuccess: effect.onSuccess, defenses: save.defenses, evasion: save.evasion }, true, ctx.deps.rng)) }
          : {}),
        ...options.pending,
      };
      ops.push(
        holder
          ? pendingInspiration(ctx, {
              characterId: holder.id,
              characterName: holder.name,
              label: effect.name.slice(0, 100),
              dc: effect.dc,
              roll: { mode: save.input.mode, dice: result.roll.dice, natural: result.roll.natural, modifier: save.input.modifier, total: result.roll.total, notes: d20StepNotes(result.roll.steps).slice(0, 50) },
              wait: { kind: 'save', save: consequences },
            })
          : addPendingSave({ id: ctx.deps.newId(), ...consequences }),
      );
    }
    return {
      targetTokenId: target.id,
      targetName: target.name,
      mode: save.input.mode,
      dice: result.roll.dice,
      ...recordedSheetDiceTerms(result.roll, save.input.mode),
      ...modifierDiceFields(result.roll.steps),
      natural: result.roll.natural,
      modifier: save.input.modifier,
      total: result.roll.total,
      success: result.success,
      advantage: save.advantage,
      disadvantage: save.disadvantage,
      notes: [
        ...(protector !== undefined ? [`${protector}: sucesso automático, sem dano`] : []),
        ...d20StepNotes(result.roll.steps),
        ...conditionNotes,
        ...(skipped && !careful && rolled.length > 0 ? ['Sem o dano (tipo de criatura)'] : []),
      ].slice(0, 50),
      reminders: save.reminders.slice(0, 50),
      ...(damage ? { damage } : {}),
    };
  });

  const spellOf = options.spellOf ?? (succeeded.length === 0 ? options.spellOfOnFailure : undefined);
  const entry: ChatEntry = {
    kind: 'save_roll',
    id: entryId,
    at: ctx.deps.now(),
    authorId: playerId,
    actorName,
    label: effect.name.slice(0, 100),
    ability: effect.ability,
    dc: effect.dc,
    onSuccess: effect.onSuccess,
    visibility: options.visibility,
    ...(groups.length > 0 ? { damage: { groups: groups.map(withRecordedDamageTerms), total: rolled.reduce((sum, d) => sum + d.amount, 0) } } : {}),
    conditions: effect.conditions,
    ...(spellOf ? { spellOf } : {}),
    ...(against ? { against } : {}),
    ...(Object.keys(declared).length > 0 ? { declared } : {}),
    ...(options.pending && Object.keys(options.pending).length > 0 ? { failure: options.pending } : {}),
    results,
  };
  const combatOps = combat && consumed.size > 0 ? [ctx.replaceCombat({ ...combat, effects: combat.effects.filter((e) => !consumed.has(e.id)) })] : [];
  return { ops: [ctx.appendChat(entry), ...ops, ...combatOps], failed, succeeded, entryId, consumed };
}

/** Tira da arma os ajustes gastos: os danos extras entregues (o veneno; nota 0127) e os de um ataque (True Strike; nota 0143). */
function spentAdjustments(holder: { character: SessionCharacter; instanceId: string }, riderIds: readonly string[]): PatchOp[] {
  const { character, instanceId } = holder;
  const kept = character.adjustments.filter(
    (a) => !(a.weapon === instanceId && (a.oneAttack === true || a.effects.some((e) => e.type === 'attack_rider' && e.consumed === true && riderIds.includes(e.id)))),
  );
  return kept.length === character.adjustments.length ? [] : [{ op: 'replace', path: toPointer('characters', character.id, 'adjustments'), value: kept }];
}

/** A salvaguarda de um token: a da ficha do personagem ligado ou a do bloco do monstro, com as defesas dele. */
export function saveOf(
  ctx: SessionContext,
  token: Token,
  ability: Ability,
  against: RollAgainst | undefined,
  declared: { advantage?: boolean | undefined; disadvantage?: boolean | undefined } = {},
): SheetD20 & { defenses: Defenses; evasion: boolean } {
  if (token.characterId !== null) {
    const character = ctx.current.characters[token.characterId];
    const sheet = character ? ctx.deps.characterSheet(character) : undefined;
    const roll = sheet ? sheetD20(sheet, { kind: 'save', ability }, declared, against) : undefined;
    if (!sheet || !roll) throw violation(`${token.name}: o personagem ainda não tem ficha`);
    // A ficha já tira a Evasion de quem está Incapacitado (nota 0086).
    return { ...roll, defenses: withTimedResistance(ctx, token, sheet.defenses), evasion: sheet.evasion.includes(ability) };
  }
  const block = ctx.creatureOf(token);
  if (!block) throw violation(`${token.name}: sem salvaguarda conhecida (não é personagem nem monstro do compêndio)`);
  const { creature, defenses, reminders } = block;
  const state = ctx.conditionsOf(token);
  // Bônus do bloco, com a Exaustão e as condições (Paralisado falha em FOR e DES).
  // Os traços do bloco (Magic Resistance, Bloodied Frenzy; nota 0093).
  const traits = monsterTraitRoll(ctx, token, { kind: 'save', ability }, { against });
  // As auras dos personagens aliados que alcançam o monstro (Aura of Protection; nota 0114).
  const auras = characterAurasOnToken(ctx.current, (c) => ctx.deps.characterSheet(c), token);
  const roll = creatureD20({ label: 'Salvaguarda do bloco', modifier: creatureSaveBonus(creature, ability), parts: creatureSaveContributions(creature, ability) }, state, { kind: 'save', ability }, declared, [...token.spellEffects, ...auras, ...tokenEquipmentRollEffects(creature, token, id => ctx.deps.item(id), 'save')], traits);
  // Evasion do bloco (o Assassin), menos Incapacitado (nota 0086).
  const evasion = !state.conditions.has('incapacitated') && creature.traits.some((t) => t.effects.some((e) => e.type === 'evasion' && e.ability === ability));
  return { ...roll, reminders: [...roll.reminders, ...reminders], defenses: withTimedResistance(ctx, token, defenses), evasion };
}
