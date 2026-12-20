import { recordedDiceTerms } from './damage-playback';
import { addAction } from './turn-attacks';
import { applyDamage, availableHitDice, availableUses, CONDITION_NAME, damageNotes, type DerivedSheet, currentHitPoints, halvedHitDieHealing, hitDieHealing, featureEnded, recoverChosenSlots, recoverPactSlots, withCreatedSlot, isMonkWeapon, rollActionDamage, isPoolUse, UNARMED_INSTANCE_ID, poolConditions, type ResolvedFeaturePart, type SheetFeatureUse, type SheetRiderOption, type TurnExpiry, wearsHeavyArmor } from 'rules-engine';
import { type Combat, HitDieSchema, type IntentData, MAX_ADJUSTMENTS, type PatchOp, type TimedEffect, type Role, sameCaster, type SessionCharacter, type SessionState, type Token, toPointer } from '../../shared/protocol';
import { restRules } from './afflictions';
import { untilNextTurn } from './conditions';
import { type SessionContext, violation } from './context';
import { applyItemFailure, selfTarget } from './items';
import { creatureTypeOf, hasMark, makeAttack, rollSaves, targetOf } from './attacks';
import { changeCharacterHp } from './vitality';
import { timedEffectEntry } from './combat';
import { changeResource, latestSlots, latestSpent } from './resources';
import { applyConditionPart, applyHealing, ConditionLedger, liftConditions } from './spell-effects';
import { endConcentration } from './vitality';
import { changeSpellSlot } from './spell-slots';
import { manyMarkKeys } from './protector';
import { proposalOp } from './proposals';
import { worthProposing } from './monster-damage';

/** Usar características da ficha (notas 0078, 0082 e 0083). Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'] as const;

const withoutChat = (ops: PatchOp[]): PatchOp[] => ops.filter((op) => !op.path.startsWith('/chat/'));

type SpellOf = { entryId: string; part: number };

interface Using {
  playerId: string;
  role: Role;
  character: SessionCharacter;
  use: SheetFeatureUse;
  data: IntentData<'feature.use'>;
  /** O primeiro alvo (o único, fora de `many`). */
  target: Token;
  targets: Token[];
  /** Quem falhou na última salvaguarda (para o `fail_damage`). */
  failed: Token[];
  /** Efeitos temporários que começam no combate (o sucesso do Stunning Strike; nota 0083). */
  timed: TimedEffect[];
  /** O ataque de onde veio uma opção do dano extra: o dano dele não encerra as condições que ela impõe (Knock Out; nota 0085). */
  root?: string | undefined;
  /** Os ataques do turno com a ação a mais (Action Surge; nota 0104), gravados com o combate no fim. */
  turnAttacks?: Combat['turnAttacks'];
  /** Efeitos do combate gastos pelas salvaguardas do uso (Staggering Blow; nota 0105), que não voltam com o combate gravado no fim. */
  consumed?: ReadonlySet<string>;
  /** O ataque de onde veio o uso: o alvo dele e a arma (Horde Breaker, Superior Hunter's Prey; nota 0106). */
  origin?: { target: Token; weapon: { characterId: string; instanceId: string } } | undefined;
  /** O que roda depois, a partir do estado deixado pelo uso (o ataque do Horde Breaker). */
  then?: (() => PatchOp[]) | undefined;
  /** Os usos gastos e os espaços gastos depois do custo, que as partes vão mudando (nota 0111). */
  spent: Record<string, number>;
  slots: SessionCharacter['spellSlotsSpent'];
}

type UsedRider = NonNullable<Combat['usedRiders']>[number];

/** O turno em que o personagem age, se ele está no combate: para "uma vez por turno" e o "depois do Flurry". */
function turnOf(ctx: SessionContext, character: SessionCharacter): { combat: Combat; current: UsedRider[]; mark: UsedRider } | undefined {
  const { combat } = ctx.current;
  const turnTokenId = combat?.combatants[combat.turn]?.tokenId;
  if (!combat || turnTokenId === undefined || !combat.combatants.some((c) => ctx.current.tokens[c.tokenId]?.characterId === character.id)) return undefined;
  const current = (combat.usedRiders ?? []).filter((u) => u.round === combat.round && u.turnTokenId === turnTokenId);
  return { combat, current, mark: { characterId: character.id, riderId: '', round: combat.round, turnTokenId } };
}

/**
 * Confere o ataque de uma característica usada no acerto (nota 0083): um
 * `attack_roll` do personagem que acertou, com o ataque que vale, o dano
 * extra pedido, uma só por ataque (do grupo), uma vez por turno e depois do
 * uso exigido no turno. Devolve o alvo e as notas.
 */
function hitOf(
  ctx: SessionContext,
  character: SessionCharacter,
  sheet: DerivedSheet,
  use: SheetFeatureUse,
  data: IntentData<'feature.use'>,
  turn: ReturnType<typeof turnOf>,
): { target: Token; entryId: string; notes: string[]; origin: NonNullable<Using['origin']> } {
  const onHit = use.onHit;
  if (!onHit) throw violation(`${use.name} não é usada num ataque`);
  if (data.targetTokenIds !== undefined || (data.targetTokenId !== undefined && !onHit.secondTarget)) throw violation(`${use.name}: o alvo é o do ataque`);
  const entry = ctx.current.chat.find((e) => e.id === data.entryId);
  if (entry?.kind !== 'attack_roll' || entry.weapon?.characterId !== character.id) throw violation(`${use.name}: escolha um ataque de ${character.name}`);
  if (!entry.hit && !onHit.miss) throw violation(`${use.name}: só num ataque que acertou`);
  const { instanceId } = entry.weapon;
  const attack = sheet.attacks.find((a) => a.instanceId === instanceId);
  if (onHit.attacks !== 'any') {
    const unarmed = instanceId === UNARMED_INSTANCE_ID;
    const item = attack ? ctx.deps.item(attack.itemId) : undefined;
    const monk = unarmed || (item?.kind === 'weapon' && isMonkWeapon(item));
    if (onHit.attacks === 'unarmed' ? !unarmed : !monk) throw violation(`${use.name}: só com ${onHit.attacks === 'unarmed' ? 'Ataque Desarmado' : 'Ataque Desarmado ou arma de Monge'}`);
  }
  if (onHit.rider !== undefined) {
    const name = attack?.riders.find((r) => r.id === onHit.rider)?.name;
    if (name === undefined || !(entry.damage?.groups.some((g) => g.source === name) ?? false)) throw violation(`${use.name}: só no ataque com ${name ?? onHit.rider}`);
  }
  const groupOf = (featureId: string | undefined): string | undefined => {
    const other = sheet.featureUses.find((f) => f.id === featureId);
    return other?.onHit?.group ?? other?.id;
  };
  const mine = onHit.group ?? use.id;
  if (ctx.current.chat.some((e) => e.kind === 'feature_used' && e.attackOf === entry.id && groupOf(e.featureId) === mine)) throw violation(`${use.name}: já usada neste ataque`);
  const notes: string[] = [];
  if (onHit.oncePerTurn && turn?.current.some((u) => u.characterId === character.id && u.riderId === use.id)) throw violation(`${use.name}: uma vez por turno`);
  if (onHit.afterUse !== undefined) {
    const after = sheet.featureUses.find((f) => f.id === onHit.afterUse)?.name ?? onHit.afterUse;
    if (!turn) notes.push(`Fora do combate: confira se o ataque veio do ${after}`);
    else if (!turn.current.some((u) => u.characterId === character.id && u.riderId === onHit.afterUse)) throw violation(`${use.name}: só nos ataques do ${after} neste turno`);
  }
  const original = ctx.token(entry.targetTokenId);
  // A marca da magia de quem usa no alvo do ataque (Superior Hunter's Prey; nota 0106).
  if (onHit.markedBy !== undefined && !hasMark(ctx, character.id, original, onHit.markedBy)) throw violation(`${use.name}: ${original.name} não tem a sua marca`);
  const origin = { target: original, weapon: entry.weapon };
  if (!onHit.secondTarget) return { target: original, entryId: entry.id, notes, origin };
  // Outra criatura perto do alvo do ataque (Horde Breaker: 5 ft; Superior Hunter's Prey: 30 ft).
  if (data.targetTokenId === undefined) throw violation(`${use.name}: escolha a outra criatura`);
  const second = ctx.token(data.targetTokenId);
  if (second.id === original.id) throw violation(`${use.name}: escolha uma criatura diferente de ${original.name}`);
  const within = onHit.secondTarget.within;
  const distance = ctx.distanceBetween(original, second);
  if (distance !== undefined && distance > within) throw violation(`${use.name}: ${second.name} está a ${distance} ft de ${original.name} (até ${within} ft)`);
  if (distance === undefined) notes.push(`Confiram se ${second.name} está a até ${within} ft de ${original.name}`);
  return { target: second, entryId: entry.id, notes, origin };
}

/** Até o fim (ou o início) do próximo turno de quem usou, com ele no combate. */
function untilUserTurn(ctx: SessionContext, character: SessionCharacter, until: 'user_turn_start' | 'user_turn_end' | undefined): { until?: TurnExpiry; note?: string } {
  if (until === undefined) return {};
  const token = ctx.current.combat?.combatants.map((c) => ctx.current.tokens[c.tokenId]).find((t) => t?.characterId === character.id);
  if (!token) return { note: 'Fora do combate: a duração por turno fica com a mesa' };
  return { until: untilNextTurn(ctx, until === 'user_turn_start' ? 'turn_start' : 'turn_end', token.id) };
}

/** Até o fim do próximo turno do alvo (Obscure; nota 0085): com um alvo só, no combate. */
function untilTargetTurn(ctx: SessionContext, targets: readonly Token[]): { until?: TurnExpiry; note?: string } {
  const [target] = targets;
  if (!target || targets.length > 1 || !ctx.current.combat?.combatants.some((c) => c.tokenId === target.id)) return { note: 'Fora do combate: a duração por turno fica com a mesa' };
  return { until: untilNextTurn(ctx, 'turn_end', target.id) };
}

/**
 * Usa uma característica: gasta o recurso e aplica as partes. Cura, condições
 * e efeitos entram direto; um estado (Rage) vira ajuste ligado à
 * característica, que o dono encerra.
 */
export function useFeature(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'feature.use'>): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId);
  const use = sheet.featureUses.find((f) => f.id === data.featureId);
  if (!use) throw violation(`${character.name} não tem essa característica`);
  if (character.deathSaves.dead) throw violation(`${character.name} está morto`);
  if (use.forbidHeavyArmor && wearsHeavyArmor(character.inventory, (id) => ctx.deps.item(id))) throw violation(`${use.name}: não com armadura pesada`);
  if (use.targets === 'self' && data.targetTokenId !== undefined && !use.onHit) throw violation(`${use.name} só age em quem usa`);
  // Só durante um descanso curto de quem usa (Sorcerous Restoration; nota 0109).
  if (use.during === 'short_rest' && !(ctx.current.rest?.kind === 'short' && ctx.current.rest.characterIds.includes(character.id))) {
    throw violation(`${use.name}: só durante um descanso curto`);
  }
  const turn = turnOf(ctx, character);
  if (!use.onHit && data.entryId !== undefined) throw violation(`${use.name} não é usada num ataque`);
  if (use.onHit && data.entryId === undefined) throw violation(`${use.name}: escolha o ataque que acertou`);
  const hit = use.onHit ? hitOf(ctx, character, sheet, use, data, turn) : undefined;
  let targets: Token[];
  if (hit) targets = [hit.target];
  else if (use.marked !== undefined) targets = [markedTarget(ctx, character, use, data)];
  else if (use.targets === 'many') {
    // Vários alvos, escolhidos no mapa (a área fica com quem usa; nota 0082).
    // A criatura escolhida à parte só vale para a cura `chosen` (Land's Aid; nota 0114).
    if (data.targetTokenId !== undefined && !use.parts.some((p) => p.kind === 'heal' && p.chosen)) throw violation(`${use.name}: escolha os alvos na lista`);
    const ids = data.targetTokenIds ?? [];
    if (ids.length === 0) throw violation(`${use.name}: escolha os alvos`);
    if (new Set(ids).size !== ids.length) throw violation('Alvo repetido');
    if (use.maxTargets !== undefined && ids.length > use.maxTargets) throw violation(`${use.name}: no máximo ${use.maxTargets} alvo(s)`);
    targets = ids.map((id) => ctx.token(id));
  } else {
    if (data.targetTokenIds !== undefined) throw violation(`${use.name} tem um alvo só`);
    targets = [data.targetTokenId !== undefined ? ctx.token(data.targetTokenId) : selfTarget(ctx, character).token];
  }
  const [target] = targets;
  if (!target) throw violation(`${use.name}: escolha os alvos`);
  const choices = use.parts.flatMap((p) => (p.kind === 'save' && Array.isArray(p.damage?.type) ? p.damage.type : []));
  if (data.damageType !== undefined && !choices.includes(data.damageType)) throw violation(`${use.name} não deixa escolher esse tipo de dano`);
  if (choices.length > 0 && data.damageType === undefined) throw violation(`${use.name}: escolha o tipo de dano`);

  // O custo: fixo, ou o que se tirou da reserva.
  let amount = use.cost?.amount ?? 0;
  if (isPoolUse(use)) {
    const allowed = poolConditions(use);
    const picked = data.conditions ?? [];
    if (new Set(picked).size !== picked.length) throw violation('Condição repetida');
    const costs = picked.map((c) => allowed.find((a) => a.condition === c)?.cost);
    if (costs.some((c) => c === undefined)) throw violation(`${use.name} não termina essa condição`);
    amount = (data.amount ?? 0) + costs.reduce<number>((sum, c) => sum + (c ?? 0), 0);
    if (amount < 1) throw violation(`${use.name}: escolha quanto gastar`);
  } else if ((data.amount !== undefined && !use.parts.some((p) => p.kind === 'create_slot' && p.perUse)) || data.conditions !== undefined) {
    throw violation(`${use.name} não gasta uma quantidade à escolha`);
  }
  checkConversion(ctx, character, sheet, use, data, turn);

  const ops: PatchOp[] = [];
  const notes: string[] = [...(hit?.notes ?? [])];
  if (use.cost && amount > 0) {
    // Sem usos, o outro custo, se houver (Sorcery Incarnate: 2 Pontos de Feitiçaria no Innate Sorcery; nota 0109).
    const left = (id: string): number => {
      const resource = sheet.resources.find((r) => r.id === id);
      return resource ? availableUses(resource.max, character.resourcesSpent, id) : 0;
    };
    const { fallback } = use.cost;
    const paid = left(use.cost.resourceId) < amount && fallback && !isPoolUse(use) ? fallback : { resourceId: use.cost.resourceId, amount };
    ops.push(...withoutChat(changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId: character.id, resourceId: paid.resourceId, amount: paid.amount } })));
    const resource = sheet.resources.find((r) => r.id === paid.resourceId);
    if (resource) notes.push(`${resource.name}: ${left(resource.id) - paid.amount}/${resource.max}`);
  }
  // O espaço de magia que paga o uso (Font of Inspiration; nota 0111).
  if (use.slotCost && data.slot) {
    ops.push(...withoutChat(changeSpellSlot(ctx, playerId, role, { kind: 'spell_slot.spend', data: { characterId: character.id, slot: data.slot } })));
    notes.push(data.slot === 'pact' ? 'Gastou um espaço da Magia de Pacto' : `Gastou um espaço de ${data.slot.level}º círculo`);
  }
  // A marca sai com o uso (encerrar o Quivering Palm).
  const marks = use.marked !== undefined ? Object.fromEntries(Object.entries(character.marks).filter(([id]) => id !== use.marked)) : undefined;
  if (marks) ops.push({ op: 'replace', path: toPointer('characters', character.id, 'marks'), value: marks });
  const using: Using = {
    playerId,
    role,
    character,
    use,
    data,
    target,
    targets,
    failed: [],
    timed: [],
    spent: { ...latestSpent(character, ops) },
    slots: latestSlots(character, ops),
    ...(hit ? { origin: hit.origin } : {}),
  };
  const done = [...applyFeature(ctx, using, { notes, ...(hit ? { attackOf: hit.entryId } : {}) }, ops), ...combatOps(ctx, playerId, using, turn)];
  return using.then ? ctx.inSequence(done, [using.then]) : done;
}

/** Registra o uso no chat e aplica as partes, na ordem: o registro, `before` (o gasto) e as partes. */
function applyFeature(ctx: SessionContext, using: Using, entry: { notes: string[]; attackOf?: string | undefined }, before: PatchOp[] = []): PatchOp[] {
  const { playerId, character, use } = using;
  const base = ctx.entryBase(playerId);
  const notes = [...entry.notes];
  const partOps = use.parts.flatMap((part, i) => {
    const done = usePart(ctx, using, part, { entryId: base.id, part: i });
    notes.push(...done.notes);
    return done.ops;
  });
  return [
    ctx.appendChat({
      kind: 'feature_used',
      ...base,
      characterId: character.id,
      characterName: character.name,
      featureName: use.name,
      featureId: use.id,
      ...(entry.attackOf !== undefined ? { attackOf: entry.attackOf } : {}),
      ...(use.action !== undefined ? { action: use.action } : {}),
      ...(use.duration !== undefined ? { duration: use.duration } : {}),
      notes: [...notes, ...(use.note !== undefined ? [use.note] : [])].slice(0, 50),
    }),
    ...before,
    ...partOps,
  ];
}

/**
 * Uma opção do dano extra que entrou no acerto (Cunning Strike; nota 0085):
 * age no alvo do ataque como uma característica usada nele, já paga com os
 * dados. O dano do próprio ataque não encerra o que ela impõe. Roda depois do
 * ataque, a partir do estado que ele deixou (`inSequence`).
 */
export function useRiderOption(ctx: SessionContext, playerId: string, attack: { characterId: string; riderName: string; targetTokenId: string; entryId: string }, option: SheetRiderOption): PatchOp[] {
  const character = ctx.current.characters[attack.characterId];
  const target = ctx.current.tokens[attack.targetTokenId];
  if (!character || !target) return [];
  const use: SheetFeatureUse = { id: option.id, name: `${attack.riderName}: ${option.name}`.slice(0, 100), targets: 'one', forbidHeavyArmor: false, parts: option.parts, source: option.source };
  const using: Using = { playerId, role: 'gm', character, use, data: { characterId: character.id, featureId: option.id }, target, targets: [target], failed: [], timed: [], root: attack.entryId, spent: { ...character.resourcesSpent }, slots: character.spellSlotsSpent };
  // Os efeitos do combate que a opção deixa (Brutal Strike; nota 0105).
  const notes = option.dice > 0 ? [`${String(option.dice)} dado(s) de ${attack.riderName}`] : [];
  return [...applyFeature(ctx, using, { notes, attackOf: attack.entryId }), ...combatOps(ctx, playerId, using, undefined)];
}

/** O alvo marcado pela característica (Quivering Palm), que ainda precisa estar no mapa. */
function markedTarget(ctx: SessionContext, character: SessionCharacter, use: SheetFeatureUse, data: IntentData<'feature.use'>): Token {
  if (data.targetTokenId !== undefined || data.targetTokenIds !== undefined) throw violation(`${use.name}: o alvo é o marcado`);
  const mark = use.marked !== undefined ? character.marks[use.marked] : undefined;
  if (!mark) throw violation(`${use.name}: ninguém está marcado`);
  const token = ctx.current.tokens[mark.tokenId];
  if (!token) throw violation(`${use.name}: ${mark.targetName} não está mais no mapa`);
  return token;
}

/** No combate: o uso anotado no turno (uma vez por turno, o Flurry of Blows) e os efeitos temporários que começam. */
function combatOps(ctx: SessionContext, playerId: string, using: Using, turn: ReturnType<typeof turnOf>): PatchOp[] {
  const combat = ctx.current.combat;
  const consumed = using.consumed ?? new Set<string>();
  if (!combat || (!turn && using.timed.length === 0 && !using.turnAttacks && consumed.size === 0)) return [];
  // Um efeito novo do mesmo tipo no mesmo alvo e da mesma fonte substitui o anterior (Hamstring Blow de novo).
  const replaced = (e: TimedEffect): boolean => using.timed.some((t) => t.kind === e.kind && t.targetTokenId === e.targetTokenId && t.sourceTokenId === e.sourceTokenId);
  return [
    ...using.timed.map((e) => ctx.appendChat(timedEffectEntry(ctx, playerId, 'started', e))),
    ctx.replaceCombat({
      ...combat,
      effects: [...combat.effects.filter((e) => !consumed.has(e.id) && !replaced(e)), ...using.timed],
      ...(turn ? { usedRiders: [...turn.current, { ...turn.mark, riderId: using.use.id }] } : {}),
      ...(using.turnAttacks ? { turnAttacks: using.turnAttacks } : {}),
    }),
  ];
}

function usePart(ctx: SessionContext, using: Using, part: ResolvedFeaturePart, spellOf: SpellOf): { ops: PatchOp[]; notes: string[] } {
  const { playerId, character, use, data, target } = using;
  const label = use.name.slice(0, 100);
  const common = { casterName: character.name, label, spellOf, targets: [target] };
  switch (part.kind) {
    case 'heal': {
      // Land's Aid: a cura vai na criatura escolhida, não nos alvos da salvaguarda (nota 0114).
      if (part.chosen && data.targetTokenId === undefined) throw violation(`${use.name}: escolha quem recupera PV`);
      const healed = part.chosen && data.targetTokenId !== undefined ? [ctx.token(data.targetTokenId)] : common.targets;
      return { ops: applyHealing(ctx, playerId, { ...common, targets: healed, healing: part.dice, minimum: part.minimum, temporary: part.temporary, endConditions: [] }), notes: [] };
    }
    case 'pool_heal': {
      const amount = data.amount ?? 0;
      return { ops: amount > 0 ? applyHealing(ctx, playerId, { ...common, healing: String(amount), minimum: 0, temporary: false, endConditions: [] }) : [], notes: [] };
    }
    case 'pool_restore':
      return { ops: lift(ctx, using, part.conditions.filter((c) => data.conditions?.includes(c) === true), spellOf), notes: [] };
    case 'restore':
      return { ops: lift(ctx, using, part.conditions, spellOf), notes: [] };
    case 'condition': {
      // Só em alvos até o tamanho (o Caído do Eldritch Smite: Enorme ou menor).
      const max = part.maxSize;
      if (max !== undefined && SIZES.indexOf(target.size) > SIZES.indexOf(max)) return { ops: [], notes: [`${target.name}: grande demais para ${CONDITION_NAME[part.conditions[0] ?? 'prone']}`] };
      const timing = untilUserTurn(ctx, character, part.until);
      return { ops: applyConditionPart(ctx, playerId, { ...common, conditions: part.conditions, timing }), notes: timing.note !== undefined ? [timing.note] : [] };
    }
    case 'note':
      return { ops: [], notes: [part.text] };
    case 'mark':
      // Vários de uma vez, trocando a lista (Gift of the Protectors; nota 0112).
      if (part.many) return markMany(using, part.id);
      // Um de cada vez: marcar outro substitui (Quivering Palm).
      return {
        ops: [{ op: 'replace', path: toPointer('characters', character.id, 'marks'), value: { ...character.marks, [part.id]: { tokenId: target.id, targetName: target.name } } }],
        notes: [`${target.name} está marcado`],
      };
    case 'regain': {
      const spent = using.spent[part.resource] ?? 0;
      if (spent === 0) return { ops: [], notes: [] };
      // Todos os gastos, ou até `amount` (Sorcerous Restoration: metade do nível; nota 0109).
      const regained = part.amount === undefined ? spent : Math.min(spent, part.amount);
      return { ops: [setSpent(using, part.resource, spent - regained)], notes: [`Recuperou ${regained} uso(s)`] };
    }
    case 'spend':
    case 'create_slot':
    case 'recover_slots':
      return convert(ctx, using, part);
    case 'split_heal':
      return splitHeal(ctx, using, part, spellOf);
    case 'inspire':
      return inspire(ctx, using, part.dice);
    case 'save':
      return forceSave(ctx, using, part, spellOf);
    case 'fail_damage':
      return failDamage(ctx, using, part, spellOf);
    case 'buff':
      return startState(ctx, using, part);
    case 'extra_action': {
      const added = addAction(ctx, character, use.name);
      using.turnAttacks = added.turnAttacks;
      return { ops: [], notes: [added.note] };
    }
    case 'combat_effect':
      return { ops: [], notes: combatEffect(ctx, using, part.effect) };
    case 'hit_die':
      return hitDie(ctx, using);
    case 'weapon_attack': {
      // O ataque roda depois do uso, com o estado dele (uma vez por turno anotado; nota 0106).
      const weapon = using.origin?.weapon;
      if (!weapon) throw violation(`${use.name}: só a partir de um ataque com arma`);
      using.then = () => makeAttack(ctx, playerId, using.role, { attacker: weapon, targetTokenId: target.id, visibility: 'public', use: 'other' });
      return { ops: [], notes: [`${use.name}: ataque contra ${target.name}`] };
    }
    case 'mark_damage':
      return markDamage(ctx, using, part.spellId, spellOf);
  }
}

/** Gasta o maior Dado de Vida disponível e cura quem usa: o dado mais CON, no mínimo 1 (Lifedrinker; nota 0106). */
function hitDie(ctx: SessionContext, using: Using): { ops: PatchOp[]; notes: string[] } {
  const { playerId, character, use } = using;
  const sheet = ctx.deps.characterSheet(character);
  if (!sheet) throw violation('O personagem ainda não tem ficha');
  const pool = availableHitDice(sheet.hitDice, character.hitDiceSpent)
    .filter((h) => h.available > 0)
    .sort((a, b) => b.die - a.die)[0];
  const die = HitDieSchema.safeParse(pool?.die);
  if (!pool || !die.success) throw violation(`${use.name}: ${character.name} não tem Dados de Vida disponíveis`);
  const fixedMaximum = sheet.hitDieHealing.maximum;
  const roll = fixedMaximum ? die.data : ctx.deps.rng.roll(die.data);
  const conModifier = sheet.abilities.con.modifier;
  // Weakness (Sewer Plague; nota 0133): metade da cura com Exaustão.
  const full = hitDieHealing(roll, conModifier, sheet.hitDieHealing.double);
  const weak = restRules(ctx, character).halfHitDice;
  const healed = changeCharacterHp(ctx, playerId, character, sheet, { kind: 'healing', amount: weak ? halvedHitDieHealing(full) : full });
  const key = String(pool.die) as keyof SessionCharacter['hitDiceSpent'];
  return {
    ops: [
      { op: 'replace', path: toPointer('characters', character.id, 'hitDiceSpent'), value: { ...character.hitDiceSpent, [key]: (character.hitDiceSpent[key] ?? 0) + 1 } },
      ctx.appendChat({ kind: 'hit_die', ...ctx.entryBase(playerId), characterId: character.id, characterName: character.name, die: die.data, roll, conModifier, healed: healed.result.hpChange, ...(fixedMaximum ? { fixedMaximum: true as const } : recordedDiceTerms(`1d${die.data}`, [{ sides: die.data, value: roll }])), ...(weak ? { halved: true as const } : {}) }),
      ...healed.ops,
    ],
    notes: [`Gastou um d${die.data} de Vida`],
  };
}

/** O dano extra da marca de quem usa (o do alvo do ataque) no segundo alvo, como proposta (Superior Hunter's Prey; nota 0106). */
function markDamage(ctx: SessionContext, using: Using, spellId: string, spellOf: SpellOf): { ops: PatchOp[]; notes: string[] } {
  const { playerId, character, use, target } = using;
  const origin = using.origin?.target;
  const marks = origin ? (origin.characterId !== null ? (ctx.current.characters[origin.characterId]?.adjustments ?? []) : origin.spellEffects) : [];
  const mark = marks
    .filter((m) => m.spell?.spellId === spellId && sameCaster(m.spell, { characterId: character.id, spellId }))
    .flatMap((m) => m.effects)
    .find((e) => e.type === 'target_damage' && e.within === undefined);
  if (mark?.type !== 'target_damage') throw violation(`${use.name}: o alvo do ataque não tem a sua marca`);
  const groups = rollActionDamage([{ dice: mark.dice, type: mark.damageType }], false, ctx.deps.rng);
  const amount = groups.reduce((sum, g) => sum + g.total, 0);
  const applied = applyDamage(targetOf(ctx, target).defenses, [{ amount, type: mark.damageType }], ctx.deps.rng);
  const entryId = ctx.deps.newId();
  const proposalId = worthProposing(ctx, target, applied) ? ctx.deps.newId() : undefined;
  return {
    ops: [
      ctx.appendChat({
        kind: 'spell_damage',
        id: entryId,
        at: ctx.deps.now(),
        authorId: playerId,
        spellOf,
        casterName: character.name,
        label: use.name.slice(0, 100),
        visibility: 'public',
        results: [{ targetTokenId: target.id, targetName: target.name, groups, total: applied.total, defenses: damageNotes(applied), ...(proposalId !== undefined ? { proposalId } : {}) }],
      }),
      ...(proposalId !== undefined ? [proposalOp(proposalId, entryId, target, applied)] : []),
    ],
    notes: [],
  };
}

const COMBAT_EFFECT_TEXT: Record<Extract<ResolvedFeaturePart, { kind: 'combat_effect' }>['effect'], string> = {
  steady: 'Vantagem no próximo ataque neste turno',
  hamstring: 'deslocamento −15 ft até o início do seu próximo turno',
  staggering: 'Desvantagem na próxima salvaguarda, até o início do seu próximo turno',
  sundering: '+5 no próximo ataque de outra criatura contra o alvo, até o início do seu próximo turno',
};

/**
 * Efeito temporário do combate (nota 0105): `steady` em quem usa, até o fim
 * do turno (Steady Aim); os outros no alvo, até o início do próximo turno de
 * quem usou (Brutal Strike). Fora do combate, fica com a mesa.
 */
function combatEffect(ctx: SessionContext, using: Using, kind: Extract<ResolvedFeaturePart, { kind: 'combat_effect' }>['effect']): string[] {
  const combat = ctx.current.combat;
  const own = combat?.combatants.map((c) => ctx.current.tokens[c.tokenId]).find((t) => t?.characterId === using.character.id);
  if (!combat || !own) return [`Fora do combate: ${COMBAT_EFFECT_TEXT[kind]} fica com a mesa`];
  const ownTurn = combat.combatants[combat.turn]?.tokenId === own.id;
  const until: TurnExpiry =
    kind === 'steady' ? (ownTurn ? { at: 'turn_end', tokenId: own.id, round: combat.round } : untilNextTurn(ctx, 'turn_end', own.id)) : untilNextTurn(ctx, 'turn_start', own.id);
  const target = kind === 'steady' ? own : using.target;
  using.timed.push({ id: ctx.deps.newId(), kind, sourceTokenId: own.id, targetTokenId: target.id, until });
  return [];
}

/**
 * Salvaguarda dos alvos (Breath Weapon, Turn Undead; nota 0082): a regra das
 * magias e dos itens (`rollSaves`), com o dano como proposta para o mestre e
 * as condições da falha direto, que podem acabar com dano. Alvos fora de
 * `onlyTypes` ficam de fora, com nota.
 */
function forceSave(ctx: SessionContext, using: Using, part: Extract<ResolvedFeaturePart, { kind: 'save' }>, spellOf: SpellOf): { ops: PatchOp[]; notes: string[] } {
  const { playerId, character, use, data } = using;
  const label = use.name.slice(0, 100);
  const notes: string[] = [];
  const only = part.onlyTypes;
  const max = part.maxSize;
  const rolling = using.targets.filter((t) => {
    // Grande demais (Trip: Grande ou menor; nota 0085).
    if (max !== undefined && SIZES.indexOf(t.size) > SIZES.indexOf(max)) {
      notes.push(`${t.name}: grande demais para ${use.name}`);
      return false;
    }
    if (!only) return true;
    const type = creatureTypeOf(ctx, t);
    if (type !== undefined && only.includes(type)) return true;
    notes.push(`${t.name}: ${type === undefined ? 'tipo de criatura desconhecido' : 'não é do tipo que a característica afeta'}`);
    return false;
  });
  using.failed = [];
  if (rolling.length === 0) return { ops: [], notes };
  const type = Array.isArray(part.damage?.type) ? data.damageType : part.damage?.type;
  const damage = part.damage && type !== undefined ? [{ dice: part.damage.dice, type }] : [];
  const timing = part.until === 'target_turn_end' ? untilTargetTurn(ctx, rolling) : untilUserTurn(ctx, character, part.until);
  if (timing.note !== undefined && part.conditions.length > 0) notes.push(timing.note);
  const endsOnDamage = using.root ?? spellOf.entryId;
  const item = part.conditions.length > 0 ? { label, conditions: part.conditions, ...(part.endsOnDamage ? { endsOnDamage } : {}), ...(timing.until ? { until: timing.until } : {}) } : undefined;
  if (part.failNote !== undefined) notes.push(`Na falha: ${part.failNote}`);
  const except = part.damage?.exceptTypes;
  const [first] = part.conditions;
  const saves = rollSaves(ctx, playerId, {
    actorName: character.name,
    effect: { name: label, ability: part.ability, dc: part.dc, damage, onSuccess: part.onSuccess, conditions: part.conditions },
    against: first !== undefined ? { condition: first } : undefined,
    targets: rolling,
    visibility: 'public',
    spellOf,
    ...(item ? { pending: { item } } : {}),
    ...(except ? { skipDamage: (t: Token) => { const type = creatureTypeOf(ctx, t); return type !== undefined && except.includes(type); } } : {}),
  });
  using.failed = saves.failed;
  using.consumed = new Set([...(using.consumed ?? []), ...saves.consumed]);
  if (part.successEffect === 'stunning') notes.push(...stunning(ctx, using, saves.succeeded));
  const ops = [...saves.ops, ...(item && saves.failed.length > 0 ? applyItemFailure(ctx, playerId, item, saves.failed, saves.entryId) : [])];
  return { ops, notes };
}

/**
 * O sucesso do Stunning Strike (nota 0083): Vantagem no próximo ataque contra
 * o alvo até o início do próximo turno de quem usou, como efeito do combate.
 */
function stunning(ctx: SessionContext, using: Using, succeeded: Token[]): string[] {
  if (succeeded.length === 0) return [];
  const combat = ctx.current.combat;
  const own = combat?.combatants.map((c) => ctx.current.tokens[c.tokenId]).find((t) => t?.characterId === using.character.id);
  if (!combat || !own) return ['Fora do combate: a Vantagem no próximo ataque contra o alvo fica com a mesa'];
  const until = untilNextTurn(ctx, 'turn_start', own.id);
  using.timed.push(...succeeded.map((t): TimedEffect => ({ id: ctx.deps.newId(), kind: 'stunning', sourceTokenId: own.id, targetTokenId: t.id, until })));
  return [];
}

/** Dano a mais em quem falhou (Sear Undead): rolado uma vez, com as defesas de cada um, como proposta. */
function failDamage(ctx: SessionContext, using: Using, part: Extract<ResolvedFeaturePart, { kind: 'fail_damage' }>, spellOf: SpellOf): { ops: PatchOp[]; notes: string[] } {
  const { playerId, character, use, failed } = using;
  if (failed.length === 0 || part.dice === '0') return { ops: [], notes: [] };
  const groups = rollActionDamage([{ dice: part.dice, type: part.type }], false, ctx.deps.rng);
  const amount = groups.reduce((sum, g) => sum + g.total, 0);
  const entryId = ctx.deps.newId();
  const ops: PatchOp[] = [];
  const results = failed.map((target) => {
    const applied = applyDamage(targetOf(ctx, target).defenses, [{ amount, type: part.type }], ctx.deps.rng);
    const proposalId = worthProposing(ctx, target, applied) ? ctx.deps.newId() : undefined;
    if (proposalId !== undefined) ops.push(proposalOp(proposalId, entryId, target, applied));
    return { targetTokenId: target.id, targetName: target.name, groups, total: applied.total, defenses: damageNotes(applied), ...(proposalId !== undefined ? { proposalId } : {}) };
  });
  return {
    ops: [ctx.appendChat({ kind: 'spell_damage', id: entryId, at: ctx.deps.now(), authorId: playerId, spellOf, casterName: character.name, label: use.name.slice(0, 100), visibility: 'public', results }), ...ops],
    notes: [],
  };
}

/** Bardic Inspiration: o dado fica com outro personagem, um de cada vez (nota 0079). */
function inspire(ctx: SessionContext, using: Using, dice: string): { ops: PatchOp[]; notes: string[] } {
  const { character, use, target } = using;
  const holder = target.characterId !== null ? ctx.current.characters[target.characterId] : undefined;
  if (!holder) throw violation(`${use.name}: escolha o token de outro personagem`);
  if (holder.id === character.id) throw violation(`${use.name}: inspira outra criatura, não quem usa`);
  if (holder.deathSaves.dead) throw violation(`${holder.name} está morto`);
  if (holder.inspiration) throw violation(`${holder.name} já tem um dado de ${holder.inspiration.name}`);
  return {
    ops: [{ op: 'replace', path: toPointer('characters', holder.id, 'inspiration'), value: { dice, name: use.name.slice(0, 100), giverId: character.id, giverName: character.name } }],
    notes: [`${holder.name} recebe um dado de ${use.name} (${dice})`],
  };
}

function lift(ctx: SessionContext, using: Using, conditions: Extract<ResolvedFeaturePart, { kind: 'restore' }>['conditions'], spellOf: SpellOf): PatchOp[] {
  if (conditions.length === 0) return [];
  const { playerId, character, use, target } = using;
  const lifted = liftConditions(ctx, playerId, new ConditionLedger(ctx), target, conditions, use.name);
  if (lifted.ops.length === 0) return [];
  return [
    ctx.appendChat({ kind: 'spell_applied', ...ctx.entryBase(playerId), spellOf, casterName: character.name, label: use.name.slice(0, 100), results: [{ targetTokenId: target.id, targetName: target.name, notes: lifted.notes }] }),
    ...lifted.ops,
  ];
}

/** O estado (Rage, Innate Sorcery) entra na ficha de quem usou; usar de novo renova. */
function startState(ctx: SessionContext, using: Using, part: Extract<ResolvedFeaturePart, { kind: 'buff' }>): { ops: PatchOp[]; notes: string[] } {
  const { playerId, character, use, data } = using;
  if (part.weapon) {
    const attack = ctx.deps.characterSheet(character)?.attacks.find((a) => a.instanceId === data.weaponId);
    if (attack?.kind !== 'melee') throw violation(`${use.name}: escolha uma arma corpo a corpo empunhada`);
  } else if (data.weaponId !== undefined) throw violation(`${use.name} não age numa arma`);
  const kept = character.adjustments.filter((a) => a.feature?.id !== use.id);
  if (kept.length >= MAX_ADJUSTMENTS) throw violation(`No máximo ${MAX_ADJUSTMENTS} ajustes por personagem`);
  const timing = untilUserTurn(ctx, character, part.until);
  const endsOn = part.endsOn ?? [];
  if (featureEnded(endsOn, { conditions: character.conditions.active.map((c) => c.condition), heavyArmor: false, dead: false })) throw violation(`${use.name}: ${character.name} não pode agora (condições)`);
  const adjustment: SessionCharacter['adjustments'][number] = {
    id: ctx.deps.newId(),
    name: use.name.slice(0, 100),
    effects: part.effects,
    feature: { id: use.id, endsOn, ...(part.noSpells ? { noSpells: true } : {}) },
    ...(data.weaponId !== undefined ? { weapon: data.weaponId } : {}),
    ...(timing.until ? { until: timing.until } : {}),
  };
  return {
    ops: [
      { op: 'replace', path: toPointer('characters', character.id, 'adjustments'), value: [...kept, adjustment] },
      ...(part.noSpells ? endConcentration(ctx, playerId, character, 'ended', [use.name]) : []),
    ],
    notes: timing.note !== undefined ? [timing.note] : [],
  };
}

/** Os estados que acabaram com a mudança: condição que os encerra, armadura pesada ou morte. */
export function endedFeatures(ctx: SessionContext, playerId: string, state: SessionState): PatchOp[] {
  return Object.values(state.characters).flatMap((character) => {
    if (!character.adjustments.some((a) => a.feature && a.feature.endsOn.length > 0)) return [];
    const situation = {
      conditions: character.conditions.active.map((c) => c.condition),
      heavyArmor: wearsHeavyArmor(character.inventory, (id) => ctx.deps.item(id)),
      dead: character.deathSaves.dead,
    };
    const over = character.adjustments.filter((a) => a.feature && a.feature.endsOn.length > 0 && featureEnded(a.feature.endsOn, situation));
    if (over.length === 0) return [];
    return [
      { op: 'replace' as const, path: toPointer('characters', character.id, 'adjustments'), value: character.adjustments.filter((a) => !over.includes(a)) },
      ...over.map((a) => ctx.appendChat({ kind: 'spell_effect_ended', ...ctx.entryBase(playerId), characterId: character.id, characterName: character.name, effectName: a.name, reason: 'broken' })),
    ];
  });
}

// --- Recursos convertidos (nota 0111) -------------------------------------------

/** Troca os usos gastos de um recurso no estado do uso e devolve a operação. */
function setSpent(using: Using, resourceId: string, count: number): PatchOp {
  const rest = Object.fromEntries(Object.entries(using.spent).filter(([id]) => id !== resourceId));
  using.spent = count > 0 ? { ...rest, [resourceId]: count } : rest;
  return { op: 'replace', path: toPointer('characters', using.character.id, 'resourcesSpent'), value: using.spent };
}

/** Troca os espaços gastos no estado do uso e devolve a operação. */
function setSlots(using: Using, slots: SessionCharacter['spellSlotsSpent']): PatchOp {
  using.slots = slots;
  return { op: 'replace', path: toPointer('characters', using.character.id, 'spellSlotsSpent'), value: slots };
}

/**
 * O que a conversão exige antes de gastar (nota 0111): o espaço que paga o
 * uso, sem usos do recurso de `whenEmpty`, uma vez por turno, os espaços a
 * recuperar e algo a recuperar.
 */
function checkConversion(ctx: SessionContext, character: SessionCharacter, sheet: DerivedSheet, use: SheetFeatureUse, data: IntentData<'feature.use'>, turn: ReturnType<typeof turnOf>): void {
  const left = (id: string): number => {
    const resource = sheet.resources.find((r) => r.id === id);
    return resource ? availableUses(resource.max, character.resourcesSpent, id) : 0;
  };
  const resourceName = (id: string): string => sheet.resources.find((r) => r.id === id)?.name ?? id;
  if (use.whenEmpty !== undefined && left(use.whenEmpty) > 0) throw violation(`${use.name}: só sem usos de ${resourceName(use.whenEmpty)}`);
  if (use.oncePerTurn && turn?.current.some((u) => u.characterId === character.id && u.riderId === use.id)) throw violation(`${use.name}: uma vez por turno`);
  if (use.slotCost) {
    const { slot } = data;
    if (!slot) throw violation(`${use.name}: escolha o espaço de magia que paga`);
    const level = slot === 'pact' ? sheet.spellcasting.pactSlots?.level : slot.level;
    if (level === undefined || level < use.slotCost.minLevel || level > use.slotCost.maxLevel) {
      throw violation(`${use.name}: o espaço precisa ser de ${use.slotCost.minLevel}º a ${use.slotCost.maxLevel}º círculo`);
    }
  } else if (data.slot !== undefined) throw violation(`${use.name} não gasta espaço de magia`);
  if (data.amounts !== undefined && !use.parts.some((p) => p.kind === 'split_heal')) throw violation(`${use.name} não divide uma cura`);
  const choosing = use.parts.some((p) => p.kind === 'recover_slots' && p.levels !== undefined);
  if (data.slots !== undefined && !choosing) throw violation(`${use.name} não recupera espaços à escolha`);
  if (choosing && data.slots === undefined) throw violation(`${use.name}: escolha os espaços para recuperar`);
  // Recuperar usos que não foram gastos desperdiçaria o custo (Font of Inspiration com tudo cheio).
  const regains = use.parts.filter((p) => p.kind === 'regain');
  if (regains.length > 0 && regains.length === use.parts.length && regains.every((p) => (character.resourcesSpent[p.resource] ?? 0) === 0)) {
    throw violation(`${use.name}: nada a recuperar`);
  }
}

/** Gasta usos de outro recurso, cria um espaço ou recupera espaços (nota 0111). */
function convert(ctx: SessionContext, using: Using, part: Extract<ResolvedFeaturePart, { kind: 'spend' | 'create_slot' | 'recover_slots' }>): { ops: PatchOp[]; notes: string[] } {
  const { character, use, data } = using;
  const sheet = ctx.deps.characterSheet(character);
  if (!sheet) throw violation('O personagem ainda não tem ficha');
  const spendFrom = (resourceId: string, amount: number): PatchOp => {
    const resource = sheet.resources.find((r) => r.id === resourceId);
    const left = resource ? availableUses(resource.max, using.spent, resourceId) : 0;
    if (!resource || left < amount) throw violation(`${use.name}: precisa de ${amount} uso(s) de ${resource?.name ?? resourceId} e restam ${left}`);
    return setSpent(using, resourceId, Math.min(using.spent[resourceId] ?? 0, resource.max) + amount);
  };
  const nameOf = (resourceId: string): string => sheet.resources.find((r) => r.id === resourceId)?.name ?? resourceId;
  switch (part.kind) {
    case 'spend':
      return { ops: [spendFrom(part.resource, part.amount)], notes: [`Gastou ${part.amount} uso(s) de ${nameOf(part.resource)}`] };
    case 'create_slot': {
      let level = part.level ?? 0;
      const ops: PatchOp[] = [];
      const notes: string[] = [];
      if (part.perUse) {
        // Nature Magician: os usos que quem usa escolhe, `levels` círculos cada.
        const uses = data.amount ?? 0;
        if (uses < 1) throw violation(`${use.name}: escolha quantos usos de ${nameOf(part.perUse.resource)} converter`);
        level = uses * part.perUse.levels;
        if (level > 9) throw violation(`${use.name}: o espaço passaria do 9º círculo`);
        ops.push(spendFrom(part.perUse.resource, uses));
        notes.push(`Gastou ${uses} uso(s) de ${nameOf(part.perUse.resource)}`);
      }
      ops.push(setSlots(using, withCreatedSlot(using.slots, level)));
      return { ops, notes: [...notes, `Ganhou um espaço de ${level}º círculo (some no descanso longo)`] };
    }
    case 'recover_slots': {
      if (part.pact !== undefined) {
        const done = recoverPactSlots(sheet.spellcasting, using.slots, part.pact);
        if (!done.ok) throw violation(`${use.name}: ${done.error}`);
        return { ops: [setSlots(using, done.spent)], notes: [`Recuperou ${done.recovered} espaço(s) da Magia de Pacto`] };
      }
      const levels = data.slots ?? [];
      const done = recoverChosenSlots(sheet.spellcasting, using.slots, levels, { budget: part.levels ?? 0, maxSlotLevel: part.maxSlotLevel ?? 9 });
      if (!done.ok) throw violation(`${use.name}: ${done.error}`);
      return { ops: [setSlots(using, done.spent)], notes: [`Recuperou ${levels.length} espaço(s): ${[...levels].sort((a, b) => a - b).map((l) => `${l}º`).join(', ')}`] };
    }
  }
}

// --- Cura dividida e marcas em vários (nota 0112) --------------------------------

/** Marca todos os alvos do uso, trocando os marcados antes (Gift of the Protectors). */
function markMany(using: Using, id: string): { ops: PatchOp[]; notes: string[] } {
  const { character, targets } = using;
  const old = new Set(manyMarkKeys(character.marks, id));
  const kept = Object.fromEntries(Object.entries(character.marks).filter(([k]) => !old.has(k)));
  const added = Object.fromEntries(targets.map((t, i) => [`${id}_${i + 1}`, { tokenId: t.id, targetName: t.name }]));
  return {
    ops: [{ op: 'replace', path: toPointer('characters', character.id, 'marks'), value: { ...kept, ...added } }],
    notes: [`Marcados: ${targets.map((t) => t.name).join(', ')}`],
  };
}

/** Os PV de um token agora: o personagem pela ficha, ou o token com PV próprios. */
function hitPointsOf(ctx: SessionContext, token: Token): { current: number; max: number } | undefined {
  if (token.characterId !== null) {
    const character = ctx.current.characters[token.characterId];
    const sheet = character ? ctx.deps.characterSheet(character) : undefined;
    if (!character || !sheet) return undefined;
    return { current: currentHitPoints(sheet.hpMax.total, character.hp), max: sheet.hpMax.total };
  }
  return token.hp ? { current: currentHitPoints(token.hp.max, token.hp), max: token.hp.max } : undefined;
}

/**
 * A cura dividida (Preserve Life): `amounts` diz quanto cada alvo recebe,
 * somando até o total; só em quem está Sangrando e sem passar da metade dos
 * PV máximos, quando a parte pede.
 */
function splitHeal(ctx: SessionContext, using: Using, part: Extract<ResolvedFeaturePart, { kind: 'split_heal' }>, spellOf: SpellOf): { ops: PatchOp[]; notes: string[] } {
  const { playerId, character, use, data, targets } = using;
  const amounts = data.amounts;
  if (!amounts || amounts.length !== targets.length) throw violation(`${use.name}: diga quanto cada alvo recebe`);
  const sum = amounts.reduce((a, b) => a + b, 0);
  if (sum < 1) throw violation(`${use.name}: escolha quanto curar`);
  if (sum > part.total) throw violation(`${use.name}: no máximo ${part.total} PV no total (escolhidos ${sum})`);
  const ops: PatchOp[] = [];
  for (const [i, target] of targets.entries()) {
    const amount = amounts[i] ?? 0;
    if (amount === 0) continue;
    const hp = hitPointsOf(ctx, target);
    if (!hp) throw violation(`${target.name}: sem PV conhecidos, o mestre aplica`);
    const half = Math.floor(hp.max / 2);
    if (part.bloodied && hp.current > half) throw violation(`${use.name}: ${target.name} não está Sangrando`);
    if (part.upToHalf && hp.current + amount > half) throw violation(`${use.name}: ${target.name} passaria da metade dos PV (até ${Math.max(0, half - hp.current)})`);
    ops.push(...applyHealing(ctx, playerId, { casterName: character.name, label: use.name.slice(0, 100), spellOf, healing: String(amount), temporary: false, endConditions: [], targets: [target] }));
  }
  return { ops, notes: [`${sum} de ${part.total} PV divididos`] };
}
