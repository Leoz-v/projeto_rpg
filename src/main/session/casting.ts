import { mapEffectFor } from './map-effects';
import { classSourceForCast, spellClassOptions } from '../../shared/spell-class-sources';
import { initialSpellPartIndices } from 'rules-engine/spells';
import {
  CONDITION_NAME,
  addFlat,
  applyDamage,
  applySpellBoosts,
  consumeSpellMaterials,
  planSpellMaterials,
  availableSpellSlots,
  availableUses,
  checkMetamagic,
  checkActionCasts,
  checkOverchannel,
  creatureD20,
  DAMAGE_NAME,
  type DamageType,
  damageNotes,
  effectiveConditions,
  maximumDiceRng,
  monsterSpells,
  OVERCHANNEL_COUNTER,
  overchannelBacklash,
  resolveAttack,
  resolveSpellParts,
  type Rng,
  rollActionDamage,
  rollD20,
  rollDice,
  type SheetD20,
  spellAttackD20,
  type SpellBoostCast,
  spellDamageWith,
  spellMatches,
  spellReflected,
  spellReflectionOf,
  summonView,
  transmuteParts,
} from 'rules-engine';
import { alreadyChanged, recheckAttack } from './roll-reactions';
import { redactEntry } from './visibility';
import { CampaignDiceFormulaSchema, isReactionCastingTime, spellReactionProfile, type Ability, type Shape, type Spell, type Summon } from 'rules-engine/schemas';
import { contactOnHit, worthProposing } from './monster-damage';
import { MAX_SAVE_TARGETS, concentrationMatchesCast, type Concentration, type ChatEntry, type IntentData, MAX_ADJUSTMENTS, type PatchOp, type PendingSave, type Role, type SessionAdjustment, type SessionCharacter, type SpellEffectPart, type SpellLink, type Token, toPointer } from '../../shared/protocol';
import { attackCircumstances, autoCriticalNotes, makeAttack, natural20Groups, withDefenseAgainst, rollSaves, rollTargetDamage, targetDamageOf, targetOf, withCircumstances } from './attacks';
import { notAllowed, type SessionContext, violation } from './context';
import { monsterTraitRoll, traitsOf } from './monster-traits';
import { applyBuff, applyConditionPart, applyHealing, ConditionLedger, conditionTiming, imposeConditions, putSpellEffects } from './spell-effects';
import { addRepeat } from './repeat-saves';
import { timedEffectEntry } from './combat';
import { concentrateToken, endTokenConcentration } from './monster-concentration';
import { spendMonsterUse } from './monsters';
import { changeResource, latestSpent } from './resources';
import { changeSpellSlot } from './spell-slots';
import { checkCounter, counterSave, counterTarget, requireNotCountered } from './counterspell';
import { applyRevive } from './revival';
import { applyCure } from './restoration';
import { recordedDiceTerms, withRecordedDamageTerms } from './damage-playback';
import { modifierDiceFields, recordedSheetDiceTerms } from './d20-playback';
import { mirrorImage, sanctuaryBroken, sanctuaryCheck, withSpellDc } from './spell-defenses';
import { casterEffectsOps, damagePenaltyOf, enfeebledOnSuccess, hitRetaliation, linkOrigin, retaliationNotes, withDamagePenalty, createDamagePenaltyLog } from './spell-modifiers';
import { concentrate, endConcentration } from './vitality';
import { proposalOp } from './proposals';
import { requireCombatTargets } from './combat-targets';
import { npcArmorCastBlocked } from './token-block';
import { teleportToken } from './teleportation';
import { retaliationTarget } from './damage-events';
import { prepareRollInterruption } from './roll-interruption';
import { prepareInterception, storedElements } from './elemental-interception';
import { npcComponentExemption } from '../spell-presentation';
import { inventoryValue } from './npc-inventory';

/** Conjurar (nota 0053) e usar as partes da magia estruturada (nota 0055). Funções do executor da sessão (`HostSession`), sobre o `SessionContext`. */

/** Tira os registros do chat: o gasto do espaço ou do uso vai na entrada `spell_cast`. */
const withoutChat = (ops: PatchOp[]): PatchOp[] => ops.filter((op) => !op.path.startsWith('/chat/'));

/**
 * Conjura uma magia da ficha: gasta o espaço (ou o uso da magia concedida),
 * vira a Concentração do personagem se a magia exigir, tira do descanso
 * (menos truque) e publica a magia no chat. O efeito fica com a mesa.
 */
export function castSpell(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'spell.cast'>): PatchOp[] {
  const { character, sheet } = ctx.sheetOf(playerId, role, data.characterId);
  const { spellcasting } = sheet;
  ctx.requireCanCastNow(character);
  if (!spellcasting.canCast) throw violation(`${character.name} não pode conjurar vestindo armadura sem treinamento`);
  const castable = spellcasting.castable.find((c) => c.spellId === data.spellId);
  const spell = ctx.deps.spell(data.spellId);
  if (!castable || !spell) throw violation(`${character.name} não conhece essa magia`);
  for (const effect of data.effects ?? []) requireCombatTargets(ctx, playerId, role, effect.targetTokenIds, { characterId: character.id });

  // Quem conjura: o atributo pedido, ou o de maior CD (uma magia pode vir de duas classes).
  const eligibleCasters = castable.casters.filter(c => data.using === 'ritual' || !c.ritualOnly);
  const mode = typeof data.using === 'object' ? 'slots' : data.using;
  const preferred = character.spellClassSources?.[spell.id];
  const options = spellClassOptions(spellcasting, spell.id);
  if (data.classId !== undefined && !options.some(option => option.classId === data.classId && option.modes.includes(mode) && (data.ability === undefined || data.ability === option.ability))) {
    throw violation('Esta classe não pode conjurar a magia desta forma');
  }
  // A preferência só é usada se ainda for válida. Escolhas e preparação
  // continuam sendo a autoridade, e magias concedidas não são reatribuídas.
  const selected = data.classId !== undefined || preferred !== undefined
    ? classSourceForCast(spellcasting, spell.id, mode, data.classId ?? preferred, data.ability) : undefined;
  const caster = selected ? { ability: selected.ability, saveDc: selected.saveDc.total, attack: selected.attack }
    : data.ability !== undefined ? eligibleCasters.find((c) => c.ability === data.ability) : eligibleCasters[0];
  if (!caster) throw violation(`${character.name} não conjura ${spell.name} com esse atributo`);
  // Counterspell (nota 0138): confere a magia que vai ser anulada e a Reação antes de gastar o espaço.
  const profile = spellReactionProfile(spell);
  const interruptRoll = prepareRollInterruption(ctx, playerId, role, character, spell, data);
  const interception = prepareInterception(ctx, playerId, role, character, spell, data);
  if (spell.reaction && profile?.kind === 'counterspell' && !data.counter) throw violation('Escolha a magia a interromper');
  const counter = data.counter ? characterCounter(ctx, character, spell, data.counter.entryId) : undefined;
  // Reação a uma entrada (Shield; nota 0141): confere antes de gastar o espaço.
  if (data.trigger && data.counter) throw violation('Uma reação por conjuração');
  if (data.effects && (data.trigger || data.counter)) throw violation('Uma conjuração de reação não resolve partes adicionais');
  // O programa importado exige o evento. A ficha também permite lançar
  // defesas do SRD manualmente fora do fluxo de reações do chat.
  if (profile?.kind === 'shield' && spell.id.startsWith('homebrew_cst_') && !data.trigger) {
    throw violation('Use a reação no ataque que acertou você ou no dano pendente da magia');
  }
  if (profile?.kind === 'damage_retaliation' && !data.trigger) throw violation('Escolha o evento de dano que dispara a reação');
  const retaliation = data.trigger && profile?.kind === 'damage_retaliation' ? {
    target: retaliationTarget(ctx, playerId, role, character.id, data.trigger.entryId, profile.rangeFeet),
    entryId: data.trigger.entryId,
    budget: characterReactionBudget(ctx, character),
  } : undefined;
  const trigger = data.trigger && !retaliation ? spellTrigger(ctx, character, spell, data.trigger.entryId, playerId, role) : undefined;

  // Manual reaction spells still spend the same combat reaction as linked reactions.
  const manualReaction = !counter && !trigger && !retaliation && isReactionCastingTime(spell.castingTime) ? characterReactionBudget(ctx, character) : undefined;
  const notes: string[] = [...(counter?.notes ?? []), ...(trigger?.notes ?? []), ...(retaliation?.budget.notes ?? []), ...(manualReaction?.notes ?? [])];
  let ops: PatchOp[] = [];
  /** Círculo em que a magia foi conjurada (o do espaço; sem espaço, o da magia). */
  let castLevel = castable.level;
  let slotRefundDie: CastEntry['slotRefundDie'];
  const { using } = data;
  if (using === 'ritual') {
    if (!castable.ritual || castable.level === 0) throw violation(`${spell.name} não é um ritual`);
    notes.push('Ritual: sem espaço, 10 minutos a mais');
  } else if (using === 'free') {
    const { free } = castable;
    if (free === undefined) throw violation(`${spell.name} precisa de um espaço de magia`);
    if (typeof free === 'object') {
      const resource = sheet.resources.find((r) => r.id === free.resourceId);
      if (!resource) throw violation(`${spell.name} não tem uso gratuito`);
      ops = withoutChat(changeResource(ctx, playerId, role, { kind: 'resource.spend', data: { characterId: character.id, resourceId: resource.id } }));
      notes.push(`Uso de ${resource.name}: ${availableUses(resource.max, character.resourcesSpent, resource.id) - 1}/${resource.max}`);
    }
  } else {
    if (!castable.slots) throw violation(`${spell.name} não usa espaço de magia`);
    const slotLevel = using.slot === 'pact' ? spellcasting.pactSlots?.level : using.slot.level;
    if (slotLevel === undefined || slotLevel < castable.level) throw violation(`${spell.name} é de ${castable.level}º círculo: o espaço precisa ser desse círculo ou maior`);
    ops = withoutChat(changeSpellSlot(ctx, playerId, role, { kind: 'spell_slot.spend', data: { characterId: character.id, slot: using.slot } }));
    const pools = availableSpellSlots(spellcasting, character.spellSlotsSpent);
    const pool = using.slot === 'pact' ? pools.pact : pools.levels.find((p) => p.level === slotLevel);
    const label = using.slot === 'pact' ? `Espaço de Pacto (${slotLevel}º)` : `Espaço de ${slotLevel}º círculo`;
    // Free Casting (nota 0111): um d4 igual ao círculo do espaço devolve o espaço.
    const refund = sheet.slotRefund;
    const refunded = refund !== undefined && slotLevel <= refund.maxSlotLevel ? ctx.deps.rng.roll(refund.die) : undefined;
    const kept = refunded === slotLevel;
    if (refund && refunded !== undefined) slotRefundDie = { sides: refund.die, value: refunded };
    if (refund && refunded !== undefined) notes.push(`${refund.name}: d${refund.die} = ${refunded}${kept ? ', o espaço não é gasto' : ''}`);
    if (kept) ops = ops.filter((op) => op.path !== toPointer('characters', character.id, 'spellSlotsSpent'));
    if (pool) notes.push(`${label}: ${kept ? pool.available : pool.available - 1}/${pool.total}`);
    if (slotLevel > castable.level) notes.push(`Conjurada em círculo maior (${slotLevel}º)`);
    castLevel = slotLevel;
  }
  // Metamagic (nota 0109): confere as opções, gasta os pontos e muda as partes.
  const meta = data.metamagic ? castMetamagic(ctx, character, sheet, spell, data.metamagic, castLevel, ops) : undefined;
  if (meta) {
    ops = meta.ops;
    notes.push(...meta.notes);
  }
  // O Host já validou o uso da Metamagia. Subtle dispensa somente materiais
  // sem custo que não são consumidos; ritual e uso gratuito não dispensam.
  const subtle = meta !== undefined && data.metamagic?.options.includes('subtle') === true;
  const materialPlan = planSpellMaterials((spell.materialRequirements ?? []).filter(row => !subtle || row.costGp > 0 || row.consumed),
    character.form && !character.form.keepItems ? undefined : character.inventory, id => ctx.deps.item(id));
  if (materialPlan.problem) throw violation(materialPlan.problem);
  if (materialPlan.spent.size) ops.push({ op: 'replace', path: toPointer('characters', character.id, 'inventory', 'items'), value: consumeSpellMaterials(character.inventory, materialPlan).items });
  notes.push(...materialPlan.statuses.map(row => row.label + ': ' + String(row.quantity) + (row.consumed ? ' consumidos' : ' usados sem consumo')).map(note => note.slice(0, 200)));
  const partsLevel = castLevel + (meta?.levelBonus ?? 0);
  const classIds = selected ? [selected.classId] : spellcasting.classes.filter((c) => c.cantrips.includes(spell.id) || (c.spells.includes(spell.id) && (c.preparedSpellIds === undefined || c.preparedSpellIds.includes(spell.id) || (using === 'ritual' && c.classId === 'wizard')))).map((c) => c.classId);
  const base = ctx.entryBase(playerId);
  // Overchannel (nota 0110): com o espaço gasto (o círculo dele, antes do Twinned).
  const over = data.overchannel ? castOverchannel(ctx, character, sheet, spell, { classIds, ...(typeof using === 'object' ? { slotLevel: castLevel } : {}) }, ops, base.id) : undefined;
  if (over) {
    ops = over.ops;
    notes.push(...over.notes);
  }
  // Magia estruturada: as partes com os dados no círculo usado e no nível do personagem (truques),
  // com os reforços das características (Agonizing Blast, Disciple of Life; nota 0103).
  const boosted = applySpellBoosts(spell, resolveSpellParts(spell, { slotLevel: partsLevel, characterLevel: sheet.level, modifier: sheet.abilities[caster.ability].modifier }), sheet.spellBoosts, {
    classIds,
    slotLevel: typeof using === 'object' ? partsLevel : undefined,
    campaignDice: ctx.deps.rng,
  });
  const parts = meta?.transmute !== undefined ? transmuteParts(boosted.parts, meta.transmute) : boosted.parts;
  if (parts.some(part => part.count !== undefined && (!Number.isSafeInteger(part.count) || part.count < 1 || part.count > MAX_SAVE_TARGETS))) throw violation('Quantidade de alvos/aplicações da magia inválida (máximo 20)');
  // Reject missing dice before committing a slot or use, even when the effect is applied later.
  for (const part of parts) {
    const formulas = part.kind === 'heal' ? [part.healing] : 'damage' in part && Array.isArray(part.damage) ? part.damage.map(group => group.dice) : [];
    for (const formula of formulas) {
      if (/d[abeg-z]/u.test(formula) && !CampaignDiceFormulaSchema.safeParse(formula).success) {
        throw violation('A fórmula ampliada ultrapassou os limites dos dados de campanha.');
      }
      for (const [, denomination] of formula.matchAll(/\d+d([abeg-z])/gu)) {
        if (denomination !== undefined) ctx.deps.rng.customFaces?.(denomination);
      }
    }
  }
  notes.push(...boosted.notes.map((n) => n.slice(0, 200)));

  // Cada conjuração de Concentração substitui a anterior, mesmo para a mesma magia.
  if (castable.concentration) {
    ops.push(...concentrate(ctx, playerId, role, character.id, spell.id, false, base.id, meta?.extendedConcentration === true));
  }
  // Conjurar uma magia que não seja truque interrompe o descanso (SRD 5.2.1, "Short Rest").
  if (castable.level > 0) ops.push(...ctx.leaveRest(playerId, character, 'Conjurou uma magia: o descanso não vale'));

  const checked = counter?.checkToken ? checkCounter(ctx, playerId, counter.target.entry, base.id, {
    name: character.name, token: counter.checkToken, sheet, ability: caster.ability, level: castLevel,
  }) : undefined;
  const castOps = [
    ctx.appendChat({
      kind: 'spell_cast',
      ...base,
      characterId: character.id,
      spellId: spell.id,
      ...(selected ? { classId: selected.classId } : {}),
      characterName: character.name,
      spellName: spell.name.slice(0, 100),
      level: castable.level, castLevel,
      ...(counter ? { counter: checked?.record ?? { kind: 'save' as const, entryId: counter.target.entry.id } } : {}),
      using,
      castingTime: spell.castingTime.slice(0, 100),
      range: spell.range.slice(0, 100),
      duration: spell.duration.slice(0, 100),
      concentration: castable.concentration,
      description: spell.description.slice(0, 6000),
      notes: notes.slice(0, 50),
      ...(data.metamagic ? { metamagic: data.metamagic.options } : {}),
      ...(over ? { overchannel: over.field } : {}),
      ...(slotRefundDie ? { slotRefundDie } : {}),
      // As criaturas que a magia cria, no círculo usado (nota 0119).
      ...(spell.summon ? { summon: castSummon(ctx, spell.summon, spell.id, { cast: castLevel, spell: spell.level }, { attackBonus: caster.attack.total, saveDc: caster.saveDc, abilityModifier: sheet.abilities[caster.ability].modifier }) } : {}),
      // A forma que a magia dá (nota 0121): o ND máximo pelo nível de quem conjura.
      ...(spell.shape ? { shape: castShape(spell.shape, spell.id, sheet.level, caster.saveDc) } : {}),
      ...(parts.length > 0
        ? {
            effect: {
              spellId: spell.id,
              ability: caster.ability,
              saveDc: caster.saveDc,
              attackBonus: caster.attack.total,
              parts: parts.map((p) => (p.label ? { ...p, label: p.label.slice(0, 100) } : p)),
              ...(spell.area ? { area: spell.area } : {}),
              ...(spell.animation ? { animation: spell.animation } : {}),
              ...mapEffectFor(ctx, 'spell', spell.id),
            },
          }
        : {}),
    }),
    ...ops,
  ];
  // Após a primeira conjuração, não se troca a preparação restante do descanso.
  if (character.wizardPreparation?.canChange) castOps.push({ op: 'add', path: toPointer('characters', character.id, 'wizardPreparation'), value: { ...character.wizardPreparation, revision: character.wizardPreparation.revision + 1, canChange: false } });
  if (character.druidPreparation?.canChange) castOps.push({ op: 'add', path: toPointer('characters', character.id, 'druidPreparation'), value: { ...character.druidPreparation, revision: character.druidPreparation.revision + 1, canChange: false } });
  // O Sanctuary de quem conjura acaba (nota 0141).
  const casterToken = Object.values(ctx.current.tokens).find((t) => t.characterId === character.id && t.mapId === ctx.current.activeMapId);
  castOps.push(...sanctuaryBroken(ctx, playerId, casterToken));
  if (interruptRoll) return ctx.inSequence([...castOps, ...(manualReaction?.ops ?? [])], [interruptRoll]);
  if (interception) return ctx.inSequence([...castOps, ...(manualReaction?.ops ?? [])], [() => interception(castLevel)]);
  // A salvaguarda de quem conjurou a magia anulada, com a CD desta conjuração; a Reação fica marcada.
  if (counter && checked) return ctx.inSequence([...castOps, ...counter.reaction], [checked.resolve]);
  if (counter) return ctx.inSequence([...castOps, ...counter.reaction], [() => counterSave(ctx, playerId, counter.target, character.name, caster.saveDc)]);
  if (retaliation) return ctx.inSequence([...castOps, ...retaliation.budget.ops, ctx.appendChat({
    kind: 'spell_reaction', ...ctx.entryBase(playerId), entryOf: retaliation.entryId,
    characterId: character.id, characterName: character.name, spellName: spell.name.slice(0, 100), notes: ['Reação ao dano confirmado'],
  })], [() => useSpellEffect(ctx, playerId, role, { entryId: base.id, part: 0, targetTokenIds: [retaliation.target.id] }, true)]);
  if (data.effects !== undefined) {
    const initial = initialSpellPartIndices(spell);
    if (data.effects.length !== initial.length || new Set(data.effects.map(effect => effect.part)).size !== initial.length ||
      data.effects.some(effect => !initial.includes(effect.part) || parts[effect.part] === undefined)) {
      throw violation('Configure apenas as partes iniciais da magia ou resolva depois');
    }
    const mapId = ctx.current.activeMapId;
    if (mapId === null || data.effects.some(effect => effect.targetTokenIds.some(id => ctx.current.tokens[id]?.mapId !== mapId))) {
      throw violation('Escolha alvos no mapa ativo');
    }
    return ctx.inSequence([...castOps, ...(manualReaction?.ops ?? [])], [...data.effects].sort((a, b) => a.part - b.part).map(effect => () => useSpellEffect(ctx, playerId, role, { ...effect, entryId: base.id })));
  }
  if (!trigger) return [...castOps, ...(manualReaction?.ops ?? [])];
  // O efeito entra em quem conjura na hora; depois, o ataque é conferido de novo (ou o dano da magia sai).
  const link = { characterId: character.id, spellId: spell.id, ...(castable.concentration ? { castingId: base.id } : {}) };
  const part = parts[trigger.part];
  if (part?.kind !== 'buff') throw violation(`${spell.name} não reage assim`);
  return ctx.inSequence(
    [...castOps, ...trigger.reaction],
    [
      () =>
        applyBuff(ctx, playerId, {
          casterName: character.name,
          label: spell.name.slice(0, 100),
          spellOf: { entryId: base.id, part: trigger.part },
          name: effectName(spell.name, undefined, character.name),
          effects: part.effects,
          endConditions: part.endConditions,
          link,
          targets: [trigger.token],
          timing: conditionTiming(ctx, part.effectsEnd, link),
        }),
      () => trigger.resolve(playerId),
    ],
  );
}

/** Shared character reaction budget for linked and manually adjudicated spells.
 * Validate before resource expenditure; the returned ops commit atomically with the cast. */
function characterReactionBudget(ctx: SessionContext, character: SessionCharacter): { ops: PatchOp[]; notes: string[] } {
  if (character.deathSaves.dead) throw violation(`${character.name} está morto`);
  if (effectiveConditions(character.conditions.active.map(c => c.condition)).has('incapacitated')) throw violation(`${character.name} está Incapacitado: sem Reação`);
  const combat = ctx.current.combat;
  if (!combat || !combat.combatants.some(c => ctx.current.tokens[c.tokenId]?.characterId === character.id)) {
    return { ops: [], notes: ['Fora do combate: confiram se a Reação já foi usada nesta rodada'] };
  }
  if (combat.usedReactions?.some(r => r.characterId === character.id)) throw violation(`${character.name} já usou a Reação: ela volta no início do próximo turno`);
  return { ops: [ctx.replaceCombat({ ...combat, usedReactions: [...(combat.usedReactions ?? []), { characterId: character.id, round: combat.round }] })], notes: [] };
}

/**
 * Uma magia de reação contra uma entrada (Shield; nota 0141): a parte `buff`
 * com `reaction`, o token de quem conjura e a Reação livre. O ataque precisa
 * ter acertado quem conjura e não ter sido mudado; a magia de `negates`
 * precisa ter uma proposta de dano nele. `resolve` confere o ataque com a CA
 * nova (depois do efeito) ou tira o dano, e registra `spell_reaction`.
 */
function spellTrigger(
  ctx: SessionContext,
  character: SessionCharacter,
  spell: NonNullable<ReturnType<SessionContext['deps']['spell']>>,
  entryId: string,
  actorId: string,
  role: Role,
): { part: number; token: Token; notes: string[]; reaction: PatchOp[]; resolve: (playerId: string) => PatchOp[] } {
  if (spellReactionProfile(spell)?.kind !== 'shield') throw violation(`${spell.name} não é uma reação a uma rolagem`);
  const index = spell.resolution.findIndex((p) => p.kind === 'buff' && p.reaction !== undefined);
  const part = spell.resolution[index];
  if (part?.kind !== 'buff' || !part.reaction) throw violation(`${spell.name} não é uma reação a uma rolagem`);
  const { reaction } = part;
  const token = Object.values(ctx.current.tokens).find((t) => t.characterId === character.id && t.mapId === ctx.current.activeMapId);
  if (!token) throw violation(`${character.name} precisa estar no mapa`);
  const source = ctx.current.chat.find((e) => e.id === entryId);
  if (source && role !== 'gm' && redactEntry(source, { role, playerId: actorId }, ctx.current.tokens).kind === 'hidden_roll') {
    throw violation('Evento indisponível para esta reação');
  }
  if (character.adjustments.filter(a => a.spell?.spellId !== spell.id).length >= MAX_ADJUSTMENTS) {
    throw violation('Sem espaço para aplicar a proteção na ficha');
  }
  const { ops: reactionOps, notes } = characterReactionBudget(ctx, character);
  const log = (playerId: string, extra: { hit?: { before: boolean; after: boolean } }, lines: string[]): PatchOp =>
    ctx.appendChat({ kind: 'spell_reaction', ...ctx.entryBase(playerId), entryOf: entryId, characterId: character.id, characterName: character.name, spellName: spell.name.slice(0, 100), ...extra, notes: lines.map((n) => n.slice(0, 200)).slice(0, 50) });
  if (source?.kind === 'attack_roll') {
    if (source.targetTokenId !== token.id) throw violation(`${spell.name}: só quando ${character.name} é atingido`);
    if (!source.hit) throw violation('Só depois de um acerto');
    if (alreadyChanged(ctx, source.id, 'roll', undefined) || ctx.current.chat.some((e) => e.kind === 'spell_reaction' && e.entryOf === source.id)) throw violation('Esta rolagem já foi mudada');
    if (source.damage?.proposalId !== undefined && !ctx.current.proposals[source.damage.proposalId]) throw violation('O dano deste ataque já foi resolvido');
    return {
      part: index,
      token,
      notes: [`Contra o ataque de ${source.attackerName}`.slice(0, 200), ...notes],
      reaction: reactionOps,
      resolve: (playerId) => {
        const ac = targetOf(ctx, ctx.token(token.id)).ac;
        const recheck = recheckAttack(ctx, source, source.total, ac);
        return [log(playerId, { hit: { before: true, after: recheck.hits } }, [`CA ${ac}`, ...recheck.notes]), ...recheck.ops];
      },
    };
  }
  if (source?.kind === 'spell_damage') {
    const cast = ctx.current.chat.find((e) => e.id === source.spellOf.entryId);
    const negated = cast?.kind === 'spell_cast' && cast.effect !== undefined && reaction.negates.includes(cast.effect.spellId);
    if (!negated) throw violation(`${spell.name} não anula esse dano`);
    const pending = source.results.flatMap((r) => (r.targetTokenId === token.id && r.proposalId !== undefined && ctx.current.proposals[r.proposalId] ? [r.proposalId] : []));
    if (pending.length === 0) throw violation(`Sem dano pendente de ${source.label} em ${character.name}`);
    return {
      part: index,
      token,
      notes: [`Contra ${source.label}`.slice(0, 200), ...notes],
      reaction: reactionOps,
      resolve: (playerId) => [log(playerId, {}, [`${source.label}: sem dano em ${character.name}`]), ...pending.map((id): PatchOp => ({ op: 'remove', path: toPointer('proposals', id) }))],
    };
  }
  throw violation(`${spell.name}: escolha o ataque que acertou ${character.name}`);
}

/**
 * O Counterspell de um personagem (nota 0138): só a magia Counterspell, com a
 * Reação livre no combate, contra uma magia que ainda não teve efeito.
 */
function characterCounter(ctx: SessionContext, character: SessionCharacter, spell: Spell, entryId: string) {
  const profile = spellReactionProfile(spell);
  if (profile?.kind !== 'counterspell') throw violation('Só o Counterspell anula uma magia');
  const { ops: reaction, notes: budgetNotes } = characterReactionBudget(ctx, character);
  const tokens = Object.values(ctx.current.tokens).filter((t) => t.characterId === character.id);
  const token = tokens.find((t) => t.mapId === ctx.current.activeMapId) ?? tokens[0];
  const abilityCheck = profile.method === 'ability_check';
  const target = counterTarget(ctx, entryId, { token, characterId: character.id, abilityCheck, requiresSight: spell.reaction?.kind === 'counterspell' });
  const notes = [`Contra ${target.entry.spellName} (${target.entry.characterName})`.slice(0, 200), ...target.notes, ...budgetNotes];
  return { target, notes, reaction, checkToken: abilityCheck ? token : undefined };
}

/**
 * As criaturas da magia na entrada (nota 0119), no círculo usado; com o bloco
 * dentro da magia (nota 0126), os números de quem conjura para montá-lo.
 */
function castSummon(
  ctx: SessionContext,
  summon: Summon,
  spellId: string,
  levels: { cast: number; spell: number },
  numbers: { attackBonus: number; saveDc: number; abilityModifier: number },
): NonNullable<CastEntry['summon']> {
  const view = summonView(summon, (id) => ctx.deps.creature(id), levels.cast, levels.spell);
  return { ...view, ...(view.block ? { block: { ...view.block, params: { level: levels.cast, ...numbers } } } : {}), spellId };
}

/**
 * A forma da magia na entrada (notas 0121 e 0124): o Nível de Desafio máximo
 * pelo nível (ou o ND) de quem conjura, ou o do alvo, e a CD da salvaguarda.
 */
function castShape(shape: Shape, spellId: string, level: number, dc: number): NonNullable<CastEntry['shape']> {
  return { ...shape, spellId, maxCr: shape.maxCr === 'level' ? level : shape.maxCr, ...(shape.save !== undefined ? { dc } : {}) };
}

/** A opção sem custo do turno (Arcane Apotheosis), anotada com os usos do turno no combate. */
const FREE_METAMAGIC = 'metamagic_free';

/**
 * A Metamagic de uma conjuração (nota 0109): o motor confere as opções; o Host
 * gasta os pontos (somando ao que a conjuração já gastou) e anota a opção sem
 * custo no turno. No combate, ela só vale no turno de quem conjura.
 */
function castMetamagic(
  ctx: SessionContext,
  character: SessionCharacter,
  sheet: ReturnType<SessionContext['sheetOf']>['sheet'],
  spell: NonNullable<ReturnType<SessionContext['deps']['spell']>>,
  request: NonNullable<IntentData<'spell.cast'>['metamagic']>,
  castLevel: number,
  before: PatchOp[],
): { ops: PatchOp[]; notes: string[]; levelBonus: number; transmute?: DamageType | undefined; extendedConcentration: boolean } {
  // Os usos já gastos nesta conjuração (o uso gratuito da magia) entram na conta.
  const pathOf = toPointer('characters', character.id, 'resourcesSpent');
  const spentNow = latestSpent(character, before);
  const free = freeMetamagic(ctx, character);
  const checked = checkMetamagic(spell, request, {
    known: sheet.metamagic,
    activeFeatures: activeFeatures(character),
    freeAvailable: free.available,
    castLevel,
    available: (id) => {
      const resource = sheet.resources.find((r) => r.id === id);
      return resource ? availableUses(resource.max, spentNow, id) : 0;
    },
  });
  if (!checked.ok) throw violation(checked.error);
  const notes = [...checked.notes];
  const ops = [...before];
  if (checked.costs.length > 0) {
    const next: Record<string, number> = { ...spentNow };
    for (const cost of checked.costs) {
      const resource = sheet.resources.find((r) => r.id === cost.resourceId);
      const used = Math.min(next[cost.resourceId] ?? 0, resource?.max ?? 0) + cost.amount;
      next[cost.resourceId] = used;
      if (resource) notes.push(`${resource.name}: ${resource.max - used}/${resource.max}`);
    }
    ops.push({ op: 'replace', path: pathOf, value: next });
  }
  if (checked.freeUsed) {
    const used = free.use();
    ops.push(...used.ops);
    notes.push(...used.notes);
  }
  return { ops, notes, levelBonus: checked.levelBonus, transmute: checked.transmute, extendedConcentration: checked.extendedConcentration };
}

/** As características com o estado ativo agora (o Innate Sorcery). */
export const activeFeatures = (character: SessionCharacter): Set<string> => new Set(character.adjustments.flatMap((a) => (a.feature ? [a.feature.id] : [])));

/**
 * A opção sem custo do turno (Arcane Apotheosis; nota 0109): no combate, só no
 * turno de quem conjura e uma vez; fora dele, sempre, com nota. `use` a anota.
 */
export function freeMetamagic(ctx: SessionContext, character: SessionCharacter): { available: boolean; use: () => { ops: PatchOp[]; notes: string[] } } {
  const combat = ctx.current.combat;
  const turnTokenId = combat?.combatants[combat.turn]?.tokenId;
  const inCombat = combat?.combatants.some((c) => ctx.current.tokens[c.tokenId]?.characterId === character.id) === true;
  const myTurn = turnTokenId !== undefined && ctx.current.tokens[turnTokenId]?.characterId === character.id;
  const usedFree = combat?.usedRiders?.some((u) => u.characterId === character.id && u.riderId === FREE_METAMAGIC && u.round === combat.round && u.turnTokenId === turnTokenId) === true;
  return {
    available: !inCombat || (myTurn && !usedFree),
    use: () => {
      if (combat && inCombat && turnTokenId !== undefined) {
        const current = (combat.usedRiders ?? []).filter((u) => u.round === combat.round && u.turnTokenId === turnTokenId);
        return { ops: [ctx.replaceCombat({ ...combat, usedRiders: [...current, { characterId: character.id, riderId: FREE_METAMAGIC, round: combat.round, turnTokenId }] })], notes: [] };
      }
      return { ops: [], notes: ['Fora do combate: confira a opção sem custo, uma por turno'] };
    },
  };
}

/**
 * O Overchannel de uma conjuração (nota 0110): o motor confere a magia e o
 * espaço; o Host conta o uso desde o descanso longo e, do segundo em diante,
 * rola o dano Necrótico em quem conjura, que vira proposta para o mestre e
 * ignora Resistência e Imunidade.
 */
function castOverchannel(
  ctx: SessionContext,
  character: SessionCharacter,
  sheet: ReturnType<SessionContext['sheetOf']>['sheet'],
  spell: NonNullable<ReturnType<SessionContext['deps']['spell']>>,
  cast: SpellBoostCast,
  before: PatchOp[],
  entryId: string,
): { ops: PatchOp[]; notes: string[]; field: NonNullable<CastEntry['overchannel']> } {
  const checked = checkOverchannel(spell, sheet.overchannel, cast);
  if (!checked.ok) throw violation(checked.error);
  const { overchannel } = sheet;
  if (!overchannel || cast.slotLevel === undefined) throw violation('Você não tem o Overchannel');
  const spentNow = latestSpent(character, before);
  const use = (spentNow[OVERCHANNEL_COUNTER] ?? 0) + 1;
  const ops: PatchOp[] = [...before, { op: 'replace', path: toPointer('characters', character.id, 'resourcesSpent'), value: { ...spentNow, [OVERCHANNEL_COUNTER]: use } }];
  const notes = [...checked.notes, `${overchannel.name}: ${use}º uso desde o descanso longo`];
  const combat = ctx.current.combat;
  const turnTokenId = combat?.combatants[combat.turn]?.tokenId;
  const field: NonNullable<CastEntry['overchannel']> = { use, ...(combat && turnTokenId !== undefined ? { turn: { round: combat.round, turnTokenId } } : {}) };
  const dice = overchannelBacklash(overchannel, use, cast.slotLevel);
  if (dice === undefined) return { ops, notes, field };
  const roll = rollDice(dice, ctx.deps.rng);
  const type = overchannel.backlash.damageType;
  const tokens = Object.values(ctx.current.tokens).filter((t) => t.characterId === character.id);
  const token = tokens.find((t) => t.mapId === ctx.current.activeMapId) ?? tokens[0];
  let proposalId: string | undefined;
  if (token) {
    const { defenses } = targetOf(ctx, token);
    // O dano ignora Resistência e Imunidade.
    const applied = applyDamage({ ...defenses, resistances: [], damageImmunities: [] }, [{ amount: Math.max(0, roll.total), type }], ctx.deps.rng);
    if (worthProposing(ctx, token, applied)) {
      proposalId = ctx.deps.newId();
      ops.push(proposalOp(proposalId, entryId, token, applied));
    }
  } else notes.push(`${overchannel.name}: sem token no mapa, o mestre aplica o dano`);
  field.backlash = { dice, type, rolls: roll.rolls, total: Math.max(0, roll.total), ...recordedDiceTerms(roll.expression, roll.rolls), ...(proposalId !== undefined ? { proposalId } : {}) };
  return { ops, notes, field };
}

/**
 * Conjura uma magia do bloco de um monstro (nota 0067): gasta o uso por dia e
 * publica a magia, com a CD e o bônus do bloco. Na ação que conjura mais de
 * uma (Hellfire Spellcasting; nota 0138), `extraSpellIds` traz as outras:
 * um uso só, e uma entrada `spell_cast` por magia, cada uma com as partes dela.
 */
export function castMonsterSpell(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'monster.cast'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
  if (token.dead || (token.hp && token.hp.damage >= token.hp.max)) throw violation(token.name + ' está sem PV ou morto');
  if (ctx.conditionsOf(token).conditions.has('incapacitated')) throw violation(token.name + ' está Incapacitado');
  const block = ctx.creatureOf(token);
  if (block && npcArmorCastBlocked(block.creature, token, id => ctx.deps.item(id))) throw violation('Armadura sem treinamento impede conjuração');
  // Sem `actionId`, a do Spellcasting vem antes; com ele, a da ação (nota 0096), que gasta o uso dela.
  const options = block ? monsterSpells(block.creature).filter((s) => s.action?.id === data.actionId) : [];
  const ids = [data.spellId, ...(data.extraSpellIds ?? [])];
  if (data.extraSpellIds !== undefined) {
    const checked = data.actionId !== undefined ? checkActionCasts(options, ids) : { ok: false as const, error: 'Só uma ação conjura mais de uma magia' };
    if (!checked.ok) throw violation(checked.error);
  }
  const casts = ids.map((id) => {
    const known = options.find((s) => s.spellId === id);
    const spell = ctx.deps.spell(id);
    if (!block || !known || !spell) throw violation(`${token.name} não conjura essa magia${data.actionId !== undefined ? ' por essa ação' : ''}`);
    return { known, spell, cr: block.creature.cr };
  });
  const [first] = casts;
  if (!first) throw violation('Escolha a magia');
  if (data.effects !== undefined) {
    if (casts.length !== 1) throw violation('Resolva magias múltiplas pelo chat');
    const initial = initialSpellPartIndices(first.spell);
    if (initial.length === 0 || data.effects.length !== initial.length || new Set(data.effects.map(effect => effect.part)).size !== initial.length ||
      data.effects.some(effect => !initial.includes(effect.part))) {
      throw violation('Configure apenas as partes iniciais da magia ou resolva depois');
    }
    const mapId = ctx.current.activeMapId;
    if (mapId === null || token.mapId !== mapId || data.effects.some(effect => effect.targetTokenIds.some(id => ctx.current.tokens[id]?.mapId !== mapId))) {
      throw violation('Escolha alvos no mapa ativo');
    }
    for (const effect of data.effects) requireCombatTargets(ctx, playerId, role, effect.targetTokenIds, { tokenId: token.id });
  }
  const useOps = first.known.action ? spendMonsterUse(ctx, token, first.known.action.id) : first.known.use ? spendMonsterUse(ctx, token, first.known.use.id) : [];
  // O Sanctuary do monstro que conjura acaba (nota 0141).
  useOps.push(...sanctuaryBroken(ctx, playerId, token));
  // Cada magia parte do estado da anterior (a Concentração da segunda substitui a da primeira).
  return ctx.inSequence(
    useOps,
    casts.map((cast, index) => () => monsterCast(ctx, playerId, token, cast, casts.length > 1 ? `${index + 1}ª de ${casts.length}` : undefined, undefined, data.effects ? { role, effects: data.effects } : undefined)),
  );
}

interface NpcItemSpellSource {
  itemName: string;
  notes: string[];
  chargeRoll?: CastEntry['itemChargeRoll'];
}

/** Uma magia do monstro no chat, com a Concentração dela. */
function monsterCast(
  ctx: SessionContext,
  playerId: string,
  token: Token,
  cast: { known: ReturnType<typeof monsterSpells>[number]; spell: NonNullable<ReturnType<SessionContext['deps']['spell']>>; cr: number },
  order: string | undefined,
  source?: NpcItemSpellSource,
  resolve?: { role: Role; effects: NonNullable<IntentData<'monster.cast'>['effects']> },
): PatchOp[] {
  const { known, spell } = cast;
  const current = ctx.token(token.id);
  // Every path producing a cast record passes here, including Multiattack.
  // Casting through an item intentionally uses only its own cost.
  const creature = !source ? ctx.blockOf(current) : undefined;
  const exemption = npcComponentExemption(creature?.actions.find(action => action.id === known.sourceActionId)?.description, known.note);
  const stock = current.form || current.shift ? undefined : current.npcInventory;
  const materialPlan = planSpellMaterials(source || exemption ? [] : spell.materialRequirements ?? [], stock?.inventory, id => ctx.deps.item(id));
  if (materialPlan.problem) throw violation(materialPlan.problem);
  const materialOps: PatchOp[] = materialPlan.spent.size && stock ? [{ op: 'replace', path: toPointer('tokens', token.id, 'npcInventory'),
    value: inventoryValue(stock, stock.revision + 1, consumeSpellMaterials(stock.inventory, materialPlan)) }] : [];
  const level = known.level ?? spell.level;
  const concentration = spell.concentration && !known.noConcentration;
  const base = ctx.entryBase(playerId);
  const concentrationOps = concentration ? concentrateToken(ctx, playerId, current, spell, base.id) : [];
  const parts = resolveSpellParts(spell, { slotLevel: level, characterLevel: 1, modifier: known.modifier });
  if (parts.some(part => part.count !== undefined && (!Number.isSafeInteger(part.count) || part.count < 1 || part.count > MAX_SAVE_TARGETS))) throw violation('Quantidade de alvos/aplicações da magia inválida (máximo 20)');
  const castOps: PatchOp[] = [
    ctx.appendChat({
      kind: 'spell_cast',
      ...base,
      tokenId: token.id,
      spellId: spell.id,
      characterName: token.name,
      spellName: spell.name.slice(0, 100),
      level: spell.level, castLevel: level,
      using: source ? { item: source.itemName } : 'free',
      ...(source?.chargeRoll ? { itemChargeRoll: source.chargeRoll } : {}),
      castingTime: spell.castingTime.slice(0, 100),
      range: spell.range.slice(0, 100),
      duration: spell.duration.slice(0, 100),
      concentration,
      description: spell.description.slice(0, 6000),
      // Os usos que restam são só do mestre: ficam no bloco.
      notes: [
        ...(source?.notes ?? []),
        ...(known.action ? [`Por ${known.action.name}${order !== undefined ? ` (${order})` : ''}`.slice(0, 200)] : []),
        ...(level > spell.level ? [`Conjurada em círculo maior (${level}º)`] : []),
        ...(known.note !== undefined ? [known.note.slice(0, 200)] : []),
      ],
      // A forma da magia (Shapechange; nota 0124): o ND máximo é o do monstro.
      ...(spell.shape ? { shape: castShape(spell.shape, spell.id, cast.cr, known.saveDc) } : {}),
      ...(parts.length > 0
        ? {
            effect: {
              spellId: spell.id,
              ability: known.ability,
              saveDc: known.saveDc,
              attackBonus: known.attackBonus,
              parts: parts.map((p) => (p.label ? { ...p, label: p.label.slice(0, 100) } : p)),
              ...(spell.area ? { area: spell.area } : {}),
              ...(spell.animation ? { animation: spell.animation } : {}),
              ...mapEffectFor(ctx, 'spell', spell.id),
            },
          }
        : {}),
    }),
    ...concentrationOps,
    ...materialOps,
  ];
  return resolve ? ctx.inSequence(castOps, [...resolve.effects].sort((a, b) => a.part - b.part).map(effect => () => useSpellEffect(ctx, playerId, resolve.role, { ...effect, entryId: base.id }))) : castOps;
}

/** Usa o mesmo registro e resolução de partes do monstro, sem gastar usos do bloco. */
export function castNpcItemSpell(ctx: SessionContext, playerId: string, token: Token, cast: Parameters<typeof monsterCast>[3], source: NpcItemSpellSource, costs: PatchOp[]): PatchOp[] {
  return ctx.inSequence([...costs, ...sanctuaryBroken(ctx, playerId, token)], [() => monsterCast(ctx, playerId, token, cast, undefined, source)]);
}

/** Quem usa uma parte de magia: um personagem, ou um monstro pelo token (nota 0067). */
interface SpellUser {
  name: string;
  link: SpellLink;
  /** A magia em que está concentrado. */
  concentration: Concentration | null;
  /** Token de quem conjurou no mapa do alvo, se houver. */
  tokenOn(mapId: string): Token | undefined;
  /** O d20 do ataque de magia; `against`: o alvo e o alcance, para os traços do monstro que conjura (Pack Tactics; nota 0093). */
  attackD20(attackBonus: number, declared: { advantage?: boolean | undefined; disadvantage?: boolean | undefined }, against?: { target: Token; range: 'melee' | 'ranged' }): SheetD20;
}

function spellUser(ctx: SessionContext, playerId: string, role: Role, entry: Pick<CastEntry, 'tokenId' | 'characterId' | 'id' | 'concentration'>, effect: NonNullable<CastEntry['effect']>): SpellUser {
  const { tokenId } = entry;
  if (tokenId !== undefined) {
    const token = ctx.token(tokenId);
    if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
    return {
      name: token.name,
      link: { tokenId, spellId: effect.spellId, ...(entry.concentration && token.concentration?.castingId !== undefined ? { castingId: entry.id } : {}) },
      concentration: token.concentration,
      tokenOn: (mapId) => (token.mapId === mapId ? token : undefined),
      attackD20: (attackBonus, declared, against) =>
        creatureD20(
          { label: 'Bônus de ataque de magia', modifier: attackBonus },
          ctx.conditionsOf(token),
          { kind: 'attack', attackKind: 'spell' },
          declared,
          token.spellEffects,
          monsterTraitRoll(ctx, token, { kind: 'attack', attackKind: 'spell' }, against ? { attack: { kind: 'spell', range: against.range }, target: against.target } : {}),
        ),
    };
  }
  const { character, sheet } = ctx.sheetOf(playerId, role, entry.characterId ?? '');
  return {
    name: character.name,
    link: { characterId: character.id, spellId: effect.spellId, ...(entry.concentration && character.concentration?.castingId !== undefined ? { castingId: entry.id } : {}) },
    concentration: character.concentration,
    tokenOn: (mapId) => Object.values(ctx.current.tokens).find((t) => t.characterId === character.id && t.mapId === mapId),
    attackD20: (attackBonus, declared) =>
      spellAttackD20(sheet, { ability: effect.ability, saveDc: effect.saveDc, attack: { total: attackBonus, parts: [{ label: 'Bônus de ataque de magia', value: attackBonus }] } }, declared),
  };
}

type CastEntry = Extract<ChatEntry, { kind: 'spell_cast' }>;
type SpellOf = { entryId: string; part: number };
type SpellDamage = { dice: string; type: DamageType }[];

/** O dano com o bônus de uma rolagem só (Empowered Evocation num ataque de vários raios; nota 0103) somado ao primeiro tipo. */
const withBonusOnce = (damage: SpellDamage, bonus: number | undefined): SpellDamage =>
  bonus === undefined ? damage : damage.map((d, i) => (i === 0 ? { ...d, dice: addFlat(d.dice, bonus) } : d));

/** Nome de uma parte no log: a magia, e a parte quando ela tem nome ("Ice Knife: Explosão"). */
const partLabel = (entry: Pick<CastEntry, 'spellName'>, part: SpellEffectPart): string => (part.label ? `${entry.spellName}: ${part.label}` : entry.spellName).slice(0, 100);

/** Nome do efeito na ficha ou no token: "Hex: Força (Morg)". */
const effectName = (label: string, option: string | undefined, caster: string): string => `${label}${option !== undefined ? `: ${option}` : ''} (${caster})`;

/** A arma escolhida precisa estar empunhada por um único personagem alvo e servir para a magia. */
function requireWeapon(ctx: SessionContext, rule: NonNullable<Extract<SpellEffectPart, { kind: 'buff' }>['weapon']>, targets: Token[], weaponId: string | undefined): void {
  const [target] = targets;
  const holder = target && target.characterId !== null ? ctx.current.characters[target.characterId] : undefined;
  if (!holder || targets.length !== 1) throw violation('Escolha um personagem com a arma');
  const attack = ctx.deps.characterSheet(holder)?.attacks.find((a) => a.instanceId === weaponId);
  const entry = holder.inventory.items.find((i) => i.instanceId === weaponId);
  if (!attack || !entry) throw violation('Escolha uma arma empunhada pelo alvo');
  if (rule.nonmagical && entry.itemId !== attack.itemId) throw violation('A arma já é mágica');
  if (rule.itemIds && !rule.itemIds.includes(attack.itemId)) throw violation('A magia não age nesta arma');
}

/**
 * Usa uma parte de uma magia conjurada (`spell.effect`): o Host rola os
 * ataques, as salvaguardas ou o dano direto com a CD e o bônus gravados no
 * `spell_cast`, e o dano de cada alvo vira proposta para o mestre. A cura e
 * as condições (da falha, do acerto ou sem salvaguarda) entram direto (nota 0058).
 *
 * Magia instantânea: cada parte uma vez. Magia com Concentração: só enquanto
 * quem conjurou estiver concentrado nela. As demais (Fire Shield, Glyph of
 * Warding) podem repetir; o mestre acompanha pelo chat.
 */
export function useSpellEffect(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'spell.effect'>, linkedRetaliation = false): PatchOp[] {
  const entry = ctx.current.chat.find((e) => e.id === data.entryId);
  const part = entry?.kind === 'spell_cast' ? entry.effect?.parts[data.part] : undefined;
  if (!linkedRetaliation && entry?.kind === 'spell_cast' && entry.characterId && entry.spellId &&
      !(typeof entry.using === 'object' && 'item' in entry.using)) {
    const definition = ctx.deps.spell(entry.spellId);
    if (definition && spellReactionProfile(definition)?.kind === 'damage_retaliation') throw violation('Esta reação resolve o alvo pelo evento de dano');
  }
  if (entry?.kind === 'spell_cast' && entry.effect && part) {
    const user = spellUser(ctx, playerId, role, entry, entry.effect);
    requireCombatTargets(ctx, playerId, role, data.targetTokenIds, user.link);
  }
  // Sanctuary (nota 0141): uma magia de dano sem área contra a criatura protegida pede a salvaguarda de quem conjura; na falha, o alvo sai.
  const damaging = part !== undefined && (part.kind === 'attack' || part.kind === 'damage' || (part.kind === 'save' && part.damage.length > 0));
  if (entry?.kind !== 'spell_cast' || !entry.effect || entry.effect.area || !damaging) return applySpellPart(ctx, playerId, role, data);
  const saves: PatchOp[] = [];
  const lost = new Set<string>();
  for (const id of new Set(data.targetTokenIds)) {
    const target = ctx.current.tokens[id];
    if (!target) continue;
    const caster = entry.tokenId !== undefined ? ctx.current.tokens[entry.tokenId] : Object.values(ctx.current.tokens).find((t) => t.characterId === entry.characterId && t.mapId === target.mapId);
    const check = sanctuaryCheck(ctx, playerId, caster, target, 'public');
    saves.push(...check.ops);
    if (!check.passed) lost.add(id);
  }
  if (saves.length === 0) return applySpellPart(ctx, playerId, role, data);
  const kept = data.targetTokenIds.filter((id) => !lost.has(id));
  return kept.length > 0 ? ctx.inSequence(saves, [() => applySpellPart(ctx, playerId, role, { ...data, targetTokenIds: kept })]) : saves;
}

function applySpellPart(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'spell.effect'>): PatchOp[] {
  const entry = ctx.current.chat.find((e) => e.id === data.entryId);
  if (entry?.kind !== 'spell_cast' || !entry.effect) throw violation('Magia não encontrada no chat (ou sem efeito estruturado)');
  const { effect } = entry;
  const part = effect.parts[data.part];
  if (!part) throw violation('Parte da magia não encontrada');
  const user = spellUser(ctx, playerId, role, entry, effect);
  requireNotCountered(ctx, entry.id);
  if ((entry.duration === 'Instantaneous' || part.kind === 'teleport' || (part.kind === 'buff' && part.reaction)) &&
      ctx.current.chat.some((e) => 'spellOf' in e && e.spellOf?.entryId === entry.id && e.spellOf.part === data.part)) {
    throw violation('Esta parte da magia já foi usada');
  }
  if (entry.concentration && !concentrationMatchesCast(user.concentration, effect.spellId, entry.id)) throw violation(`${user.name} não está mais concentrado em ${entry.spellName}`);
  if (part.kind !== 'attack' && part.kind !== 'save' && part.kind !== 'weapon_attack' && (data.advantage !== undefined || data.disadvantage !== undefined)) {
    throw violation('Vantagem e Desvantagem só valem nos ataques e nas salvaguardas');
  }
  if (data.condition !== undefined && !(part.kind === 'save' && part.conditionChoice)) throw violation('Esta parte não deixa a condição à escolha');
  const options = part.kind === 'buff' || part.kind === 'save' ? part.options : [];
  if (data.option !== undefined && options.length === 0 && part.kind !== 'cure') throw violation('Esta parte não tem opções');
  const option = data.option !== undefined ? options[data.option] : undefined;
  if (options.length > 0 && !option) throw violation('Escolha uma das opções da magia');
  if (data.weaponId !== undefined && !(part.kind === 'buff' && part.weapon) && part.kind !== 'weapon_attack') throw violation('Esta parte não age numa arma');
  const targets = data.targetTokenIds.map((id) => ctx.token(id));
  if (part.kind === 'teleport') {
    if (targets.length !== 1 || !data.destination) throw violation('Escolha um destino para quem conjurou');
    const target = targets[0];
    const caster = target && user.tokenOn(target.mapId);
    if (!caster || target.id !== caster.id) throw violation('Esta magia teleporta apenas quem conjurou');
    if (data.damageType !== undefined || data.amounts !== undefined || data.templateId !== undefined ||
        data.careful !== undefined || data.heightened !== undefined || data.sculpt !== undefined) {
      throw violation('Opções incompatíveis com teleporte');
    }
    const moved = teleportToken(ctx, playerId, role, caster, data.destination, part);
    return [
      ...moved,
      ctx.appendChat({
        kind: 'spell_applied', ...ctx.entryBase(playerId),
        spellOf: { entryId: entry.id, part: data.part }, casterName: user.name, label: partLabel(entry, part),
        ...(part.animation?.departure==='none'&&part.animation.arrival==='none' ? {} : {teleportAnimation:part.animation??true}),
        results: [{ targetTokenId: caster.id, targetName: caster.name, notes: ['Teleporte realizado'] }],
      }),
    ];
  }
  if (data.destination !== undefined) throw violation('Esta parte da magia não teleporta');
  if (part.kind === 'weapon_attack') return weaponAttack(ctx, playerId, role, { entry, part, data, targets, ability: effect.ability, label: partLabel(entry, part), link: user.link });
  const metamagic = metamagicTargets(ctx, entry, part, data, targets);
  const spellOf: SpellOf = { entryId: entry.id, part: data.part };
  const label = partLabel(entry, part);
  const { link } = user;
  const declared = { advantage: data.advantage, disadvantage: data.disadvantage };

  // Salvaguarda, cura, condição e bônus: alvos distintos, até `count` (sem ele, sem limite).
  if (part.kind === 'save' || part.kind === 'heal' || part.kind === 'condition' || part.kind === 'buff') {
    if (new Set(data.targetTokenIds).size !== targets.length) throw violation('Alvo repetido');
    if (part.count !== undefined && targets.length > part.count) throw violation(`${label}: até ${part.count} alvo(s) neste círculo`);
  }
  if (part.kind === 'heal') {
    if (data.amounts !== undefined && !part.split) throw violation('Esta cura não se divide');
    if (part.split && data.amounts === undefined) throw violation('Diga quantos PV vão para cada alvo');
    return applyHealing(ctx, playerId, { casterName: user.name, label, spellOf, healing: part.healing, temporary: part.temporary === true, endConditions: part.endConditions, targets, amounts: data.amounts });
  }
  if (part.kind === 'cure') {
    // Restauração (nota 0140): alvos distintos, até `count`, e a opção escolhida.
    if (new Set(data.targetTokenIds).size !== targets.length) throw violation('Alvo repetido');
    if (part.count !== undefined && targets.length > part.count) throw violation(`${label}: até ${part.count} alvo(s)`);
    return applyCure(ctx, playerId, { casterName: user.name, label, spellName: entry.spellName, spellOf, part, option: data.option, targets });
  }
  if (part.kind === 'revive') {
    // De volta da morte (nota 0139): alvos distintos, até `count`.
    if (new Set(data.targetTokenIds).size !== targets.length) throw violation('Alvo repetido');
    if (part.count !== undefined && targets.length > part.count) throw violation(`${label}: até ${part.count} alvo(s)`);
    return applyRevive(ctx, playerId, { casterName: user.name, label, spellName: entry.spellName, spellOf, part, targets });
  }
  if (part.kind === 'condition') {
    return applyConditionPart(ctx, playerId, { casterName: user.name, label, spellOf, conditions: part.conditions, timing: conditionTiming(ctx, part.conditionsEnd, link), targets });
  }
  if (part.kind === 'buff') {
    // A CD de quem conjura no Sanctuary (nota 0141).
    let effects = withSpellDc([...part.effects, ...(option?.effects ?? [])], effect.saveDc);
    const name = effectName(label, option?.label, user.name);
    if (part.weapon) {
      requireWeapon(ctx, part.weapon, targets, data.weaponId);
      if (part.weapon.spellcastingAbility) effects = [...effects, { type: 'attack_ability', ability: effect.ability, scope: 'weapon' }];
    }
    const timing = conditionTiming(ctx, part.effectsEnd, link);
    const applied = applyBuff(ctx, playerId, { casterName: user.name, label, spellOf, name, effects, endConditions: part.endConditions, link, targets, weapon: data.weaponId, timing, hpMax: part.hpMax });
    // Os efeitos em quem conjura, ligados à mesma magia (Hunter's Mark; nota 0142).
    const casterToken = targets[0] ? user.tokenOn(targets[0].mapId) : undefined;
    if (part.casterEffects.length === 0 || !casterToken) return applied;
    return ctx.inSequence(applied, [
      () => {
        const caster = ctx.current.tokens[casterToken.id] ?? casterToken;
        return casterEffectsOps(ctx, caster, link, part.casterEffects, () => putSpellEffects(ctx, { name, effects: part.casterEffects, link, targets: [caster], playerId }).ops);
      },
    ]);
  }
  const damage = spellDamageWith(part.damage, data.damageType);
  if (!damage) throw violation('Escolha o tipo de dano entre os da magia');
  // Overchannel (nota 0110): o dano da magia no máximo, no turno em que foi conjurada.
  const over = overchannelNow(ctx, entry);
  const damageRng = over.max ? maximumDiceRng(ctx.deps.rng) : ctx.deps.rng;

  if (part.kind === 'save') {
    let conditions = part.onFailConditions;
    if (part.conditionChoice) {
      if (data.condition === undefined || !conditions.includes(data.condition)) throw violation('Escolha a condição entre as da magia');
      conditions = [data.condition];
    }
    const [condition] = conditions;
    // Sleep (nota 0145): quem é imune à condição (a Exaustão) passa sozinho, como no Careful Spell.
    const immuneTo = part.autoSuccessIfImmune;
    let careful = metamagic.careful;
    if (immuneTo !== undefined) {
      const ledger = new ConditionLedger(ctx);
      const immune = targets.filter((t) => ledger.holder(t)?.immune.has(immuneTo) === true);
      if (immune.length > 0) careful = new Map([...(careful ?? []), ...immune.map((t): [string, string] => [t.id, `Imune a ${CONDITION_NAME[immuneTo]}`])]);
    }
    const saves = rollSaves(ctx, playerId, {
      actorName: user.name,
      effect: { name: label, ability: part.ability, dc: effect.saveDc, damage, onSuccess: part.onSuccess, conditions },
      // Salvaguarda contra magia: valem as Vantagens contra magias e contra a condição da falha.
      against: { source: 'spell', ...(condition ? { condition } : {}) },
      targets,
      visibility: 'public',
      spellOf,
      declared,
      pending: { spell: { ...spellOf, ...(data.option !== undefined ? { option: data.option } : {}), ...(data.condition !== undefined ? { condition: data.condition } : {}) } },
      ...metamagic,
      ...(careful ? { careful } : {}),
      damageRng,
    });
    const failure = { part, option, conditions, user, label, spellOf, dc: effect.saveDc };
    const done = saves.failed.length === 0 ? saves.ops : [...saves.ops, ...spellFailure(ctx, playerId, failure, saves.failed, saves.entryId)];
    // Ray of Enfeeblement (nota 0142): no sucesso, Desvantagem no próximo ataque.
    if (part.onSuccessNextAttack !== 'disadvantage' || saves.succeeded.length === 0) return done;
    const succeeded = saves.succeeded.map((t) => t.id);
    return ctx.inSequence(done, [() => enfeebledOps(ctx, playerId, user, succeeded)]);
  }
  if (targets.length > part.count) throw violation(`${label}: ${part.count} ${part.kind === 'attack' ? 'ataque(s)' : 'projétil(eis)'} neste círculo`);
  if (part.kind === 'damage') return directDamage(ctx, playerId, { user, spellId: effect.spellId, label, spellOf, damage, targets, bonusOnce: part.bonusOnce, damageRng });
  return spellAttacks(ctx, playerId, { user, effect, part, label, spellOf, damage, targets, declared, link, damageRng, notes: over.note !== undefined ? [over.note] : [] });
}

/**
 * O ataque com a arma de uma magia (True Strike; nota 0143): um ajuste de um
 * ataque na arma escolhida (o atributo de conjuração no lugar do normal, o
 * tipo escolhido e o dano extra do nível), e o Host faz o ataque, que não
 * conta na ação Attack. O ajuste sai com o ataque, acerte ou erre; se o
 * ataque não acontece (Sanctuary), sai também.
 */
function weaponAttack(
  ctx: SessionContext,
  playerId: string,
  role: Role,
  use: {
    entry: CastEntry;
    part: Extract<SpellEffectPart, { kind: 'weapon_attack' }>;
    data: IntentData<'spell.effect'>;
    targets: Token[];
    ability: Ability;
    label: string;
    link: SpellLink;
  },
): PatchOp[] {
  const { entry, part, data, targets, label, link } = use;
  if (!('characterId' in link)) throw violation(`${label}: só um personagem ataca com a arma da ficha`);
  const [target] = targets;
  if (!target || targets.length !== 1) throw violation(`${label}: um alvo`);
  const instanceId = data.weaponId;
  if (instanceId === undefined) throw violation('Escolha a arma usada na magia');
  if (data.damageType !== undefined && data.damageType !== part.damageType) throw violation(`${label}: o dano é o da arma ou ${DAMAGE_NAME[part.damageType]}`);
  const spellOf = { entryId: entry.id, part: data.part };
  if (Object.values(ctx.current.pendingAttacks).some((p) => p.spellOf?.entryId === entry.id && p.spellOf.part === data.part)) throw violation('Esta parte da magia já foi usada');
  const character = ctx.current.characters[link.characterId];
  if (!character) throw violation('Personagem não encontrado');
  const attack = ctx.deps.characterSheet(character)?.attacks.find((a) => a.instanceId === instanceId);
  if (!attack || !character.inventory.items.some((i) => i.instanceId === instanceId)) throw violation('Escolha uma arma equipada de quem conjurou');
  const adjustment: SessionAdjustment = {
    id: ctx.deps.newId(),
    name: label,
    weapon: instanceId,
    oneAttack: true,
    effects: [
      { type: 'attack_ability', ability: use.ability, scope: 'weapon', replaces: true },
      ...(data.damageType !== undefined ? [{ type: 'base_override' as const, damageType: data.damageType }] : []),
      ...(part.extra !== undefined ? [{ type: 'extra_damage' as const, dice: part.extra, damageType: part.damageType, scope: 'weapon' as const }] : []),
    ],
  };
  const others = character.adjustments.filter((a) => !(a.oneAttack === true && a.weapon === instanceId));
  const put: PatchOp = { op: 'replace', path: toPointer('characters', character.id, 'adjustments'), value: [...others, adjustment] };
  const intent: IntentData<'attack.make'> = {
    attacker: { characterId: character.id, instanceId },
    targetTokenId: target.id,
    visibility: 'public',
    use: 'other',
    ...(data.advantage !== undefined ? { advantage: data.advantage } : {}),
    ...(data.disadvantage !== undefined ? { disadvantage: data.disadvantage } : {}),
  };
  return ctx.inSequence(
    [put],
    [
      () => makeAttack(ctx, playerId, role, intent, undefined, undefined, spellOf),
      () => {
        // Sem o ataque (Sanctuary), o ajuste sai; com ele esperando a inspiração, fica.
        const now = ctx.current.characters[character.id];
        if (!now || Object.values(ctx.current.pendingAttacks).some((p) => p.spellOf?.entryId === entry.id)) return [];
        const kept = now.adjustments.filter((a) => a.id !== adjustment.id);
        return kept.length === now.adjustments.length ? [] : [{ op: 'replace', path: toPointer('characters', character.id, 'adjustments'), value: kept }];
      },
    ],
  );
}

/**
 * Careful e Heightened Spell numa salvaguarda (nota 0109): só se a magia foi
 * conjurada com a opção. Careful: até o modificador de CAR de quem conjurou
 * (mínimo 1) entre os alvos; Heightened: um dos alvos.
 */
function metamagicTargets(
  ctx: SessionContext,
  entry: CastEntry,
  part: SpellEffectPart,
  data: IntentData<'spell.effect'>,
  targets: Token[],
): { careful?: ReadonlyMap<string, string>; heightened?: string } {
  const { careful, heightened, sculpt } = data;
  if (careful === undefined && heightened === undefined && sculpt === undefined) return {};
  if (part.kind !== 'save') throw violation('Careful, Heightened e Sculpt Spells só valem numa salvaguarda');
  const used = entry.metamagic ?? [];
  const ids = new Set(targets.map((t) => t.id));
  const protectedBy = new Map<string, string>();
  const result: { careful?: ReadonlyMap<string, string>; heightened?: string } = {};
  if (careful !== undefined) {
    if (!used.includes('careful')) throw violation(`${entry.spellName} não foi conjurada com Careful Spell`);
    if (new Set(careful).size !== careful.length) throw violation('Careful Spell: alvo repetido');
    if (careful.some((id) => !ids.has(id))) throw violation('Careful Spell: escolha entre os alvos da salvaguarda');
    const caster = entry.characterId !== undefined ? ctx.current.characters[entry.characterId] : undefined;
    const sheet = caster ? ctx.deps.characterSheet(caster) : undefined;
    const max = Math.max(1, sheet?.abilities.cha.modifier ?? 1);
    if (careful.length > max) throw violation(`Careful Spell: até ${max} criatura(s)`);
    for (const id of careful) protectedBy.set(id, 'Careful Spell');
  }
  // Sculpt Spells (nota 0114): até 1 + o círculo da magia, numa magia do filtro.
  if (sculpt !== undefined) {
    const caster = entry.characterId !== undefined ? ctx.current.characters[entry.characterId] : undefined;
    const sheet = caster ? ctx.deps.characterSheet(caster) : undefined;
    const sculpting = sheet?.sculptSpells;
    const spell = entry.effect ? ctx.deps.spell(entry.effect.spellId) : undefined;
    if (!sheet || !sculpting || !spell) throw violation('Quem conjurou não tem Sculpt Spells');
    const classIds = entry.classId !== undefined ? [entry.classId] : sheet.spellcasting.classes.filter((c) => c.cantrips.includes(spell.id) || c.spells.includes(spell.id)).map((c) => c.classId);
    if (!spellMatches(sculpting.spell, spell, { classIds })) throw violation(`${sculpting.name} não vale em ${entry.spellName}`);
    if (new Set(sculpt).size !== sculpt.length) throw violation(`${sculpting.name}: alvo repetido`);
    if (sculpt.some((id) => !ids.has(id))) throw violation(`${sculpting.name}: escolha entre os alvos da salvaguarda`);
    const max = 1 + entry.level;
    if (sculpt.length > max) throw violation(`${sculpting.name}: até ${max} criatura(s)`);
    for (const id of sculpt) protectedBy.set(id, sculpting.name);
  }
  if (protectedBy.size > 0) result.careful = protectedBy;
  if (heightened !== undefined) {
    if (!used.includes('heightened')) throw violation(`${entry.spellName} não foi conjurada com Heightened Spell`);
    if (!ids.has(heightened)) throw violation('Heightened Spell: escolha um dos alvos da salvaguarda');
    result.heightened = heightened;
  }
  return result;
}

/** O que a falha numa parte de magia faz em quem falhou: efeitos (nota 0062) e condições (nota 0058). */
/** A falha numa salvaguarda de magia: a de sempre e, com `breaksConcentration`, a Concentração de quem falhou acaba depois (Sleet Storm; nota 0146). */
function spellFailure(ctx: SessionContext, playerId: string, failure: SpellFailure, failed: Token[], fromSave: string): PatchOp[] {
  const ops = spellFailureEffects(ctx, playerId, failure, failed, fromSave);
  if (!failure.part.breaksConcentration) return ops;
  return ctx.inSequence(
    ops,
    failed.map((target) => () => {
      const token = ctx.current.tokens[target.id];
      if (!token) return [];
      const character = token.characterId !== null ? ctx.current.characters[token.characterId] : undefined;
      if (character) return endConcentration(ctx, playerId, character, 'failed_save', [], fromSave);
      return token.concentration ? endTokenConcentration(ctx, playerId, token, 'failed_save', undefined, fromSave) : [];
    }),
  );
}

type SpellFailure = Parameters<typeof spellFailureEffects>[2];

function spellFailureEffects(
  ctx: SessionContext,
  playerId: string,
  failure: {
    part: Extract<SpellEffectPart, { kind: 'save' }>;
    option: { label: string; effects: Extract<SpellEffectPart, { kind: 'save' }>['onFailEffects'] } | undefined;
    conditions: Extract<SpellEffectPart, { kind: 'save' }>['onFailConditions'];
    user: SpellUser;
    label: string;
    spellOf: SpellOf;
    /** A CD de quem conjurou, para a salvaguarda repetida (nota 0144). */
    dc: number;
  },
  failed: Token[],
  /** A salvaguarda (`save_roll`) cuja falha impõe, para desfazer (nota 0091). */
  fromSave: string,
): PatchOp[] {
  const { part, option, conditions, user, label, spellOf } = failure;
  const ops: PatchOp[] = [];
  // A salvaguarda que o alvo repete (nota 0144), sobre as condições que a falha pôs.
  const { repeat } = part;
  const repeating = (ledger: ConditionLedger): PatchOp[] =>
    repeat
      ? failed.flatMap((target) =>
          addRepeat(ctx, ledger, target, {
            name: `${label} (${user.name})`,
            ability: part.ability,
            dc: failure.dc,
            ...(repeat.at !== undefined ? { at: repeat.at } : {}),
            ...(repeat.onDamage !== undefined ? { onDamage: repeat.onDamage } : {}),
            ...(repeat.damage ? { damage: repeat.damage.flatMap((d) => (typeof d.type === 'string' ? [{ dice: d.dice, type: d.type }] : [])) } : {}),
            ...(repeat.whileCondition !== undefined ? { whileCondition: repeat.whileCondition } : {}),
            ...(repeat.ability !== undefined ? { ability: repeat.ability } : {}),
            ...(repeat.stage ? { stage: { ...repeat.stage, successes: 0, failures: 0 } } : {}),
            magical: true,
            spell: user.link,
            save: fromSave,
          }),
        )
      : [];
  const effects = [...part.onFailEffects, ...(option?.effects ?? [])];
  if (effects.length > 0) {
    const put = putSpellEffects(ctx, { name: effectName(label, option?.label, user.name), effects, link: user.link, targets: failed, playerId });
    const results = failed.map((t) => ({ targetTokenId: t.id, targetName: t.name, notes: put.notes.get(t.id) ?? [] }));
    ops.push(ctx.appendChat({ kind: 'spell_applied', ...ctx.entryBase(playerId), spellOf, casterName: user.name, label, results }), ...put.ops);
  }
  if (conditions.length === 0) return repeat ? ctx.inSequence(ops, [() => repeating(new ConditionLedger(ctx))]) : ops;
  const ledger = new ConditionLedger(ctx);
  const origin = linkOrigin(ctx, user.link);
  const results: { targetTokenId: string; targetName: string; notes: string[] }[] = [];
  for (const target of failed) {
    const timing = conditionTiming(ctx, part.conditionsEnd, user.link, target);
    // Sleep (nota 0145): as condições acabam se o alvo sofrer dano.
    const done = imposeConditions(ctx, playerId, ledger, target, conditions, { ...timing, fromSave, origin, revealWith: fromSave, ...(repeat?.stage?.endsOnDamage ? { endsOnDamage: { entryId: fromSave } } : {}) }, label);
    ops.push(...done.ops);
    if (done.warded.length > 0) results.push({ targetTokenId: target.id, targetName: target.name, notes: done.warded });
  }
  // A condição barrada (Protection from Evil and Good, Freedom of Movement; nota 0142) fica no chat.
  if (results.length > 0) ops.push(ctx.appendChat({ kind: 'spell_applied', ...ctx.entryBase(playerId), spellOf, casterName: user.name, label, results }));
  ops.push(...repeating(ledger));
  return ops;
}

/** O sucesso no Ray of Enfeeblement (nota 0142): o efeito temporário em cada alvo que salvou, ou a nota sem combate. */
function enfeebledOps(ctx: SessionContext, playerId: string, user: SpellUser, targetIds: readonly string[]): PatchOp[] {
  const targets = targetIds.flatMap((id) => ctx.current.tokens[id] ?? []);
  const caster = targets[0] ? user.tokenOn(targets[0].mapId) : undefined;
  const started = enfeebledOnSuccess(ctx, caster, targets);
  const combat = ctx.current.combat;
  if (!combat || started.effects.length === 0) return [];
  return [...started.effects.map((e) => ctx.appendChat(timedEffectEntry(ctx, playerId, 'started', e))), ctx.replaceCombat({ ...combat, effects: [...combat.effects, ...started.effects] })];
}

/**
 * A falha aceita pelo mestre (nota 0069). Se quem conjurou saiu ou não está
 * mais concentrado, a magia acabou e nada entra.
 */
export function applySpellFailure(ctx: SessionContext, playerId: string, spell: NonNullable<PendingSave['spell']>, failed: Token[], fromSave: string): PatchOp[] {
  const cast = spell.zone ? undefined : ctx.current.chat.find((e) => e.id === spell.entryId);
  const entry = spell.zone ?? (cast?.kind === 'spell_cast' ? cast : undefined);
  if (!entry?.effect || entry.id !== spell.entryId) return [];
  const part = entry.effect.parts[spell.part];
  const gone = entry.tokenId !== undefined ? !(entry.tokenId in ctx.current.tokens) : !(entry.characterId !== undefined && entry.characterId in ctx.current.characters);
  if (part?.kind !== 'save' || gone) return [];
  const user = spellUser(ctx, playerId, 'gm', entry, entry.effect);
  if (entry.concentration && !concentrationMatchesCast(user.concentration, entry.effect.spellId, entry.id)) return [];
  return spellFailure(
    ctx,
    playerId,
    {
      part,
      option: spell.option !== undefined ? part.options[spell.option] : undefined,
      conditions: spell.condition !== undefined ? [spell.condition] : part.onFailConditions,
      user,
      label: partLabel(entry, part),
      spellOf: { entryId: entry.id, part: spell.part },
      dc: entry.effect.saveDc,
    },
    failed,
    fromSave,
  );
}

type AttackPart = Extract<SpellEffectPart, { kind: 'attack' }>;
type AttackEntry = Extract<ChatEntry, { kind: 'attack_roll' }>;

/** O que os ataques de uma parte de magia têm em comum. */
interface SpellAttackShared {
  user: SpellUser;
  effect: NonNullable<CastEntry['effect']>;
  part: AttackPart;
  label: string;
  spellOf: SpellOf;
  damage: SpellDamage;
  declared: { advantage?: boolean | undefined; disadvantage?: boolean | undefined };
  timing: ReturnType<typeof conditionTiming> | Record<string, never>;
  ledger: ConditionLedger;
  /** O RNG do dano da magia: o de sempre, ou o do dano máximo (Overchannel; nota 0110). */
  damageRng: Rng;
  /** Notas para cada ataque (o Overchannel). */
  notes: string[];
}

/**
 * Um ataque de magia contra um alvo: o d20, o acerto, o dano proposto e as
 * condições do acerto. Com `reroll`, o d20 do ataque que errou é rolado de
 * novo (Seeking Spell; nota 0110): o mesmo modo, o resto do total igual, e
 * os efeitos de combate já gastos no ataque original não se gastam de novo.
 */
function spellAttack(
  ctx: SessionContext,
  playerId: string,
  shared: SpellAttackShared,
  target: Token,
  options: { first: boolean; spent: Set<string>; reroll?: { of: AttackEntry; notes: string[] }; unaffected?: string[]; notes?: string[]; reflectionDie?: AttackEntry['reflectionDie'] },
): { entry: PatchOp; proposals: PatchOp[]; imposed: PatchOp[] } {
  const { user, effect, part, label, spellOf, damage, declared, ledger } = shared;
  const { reroll } = options;
  const attackerToken = user.tokenOn(target.mapId);
  // A defesa contra o alcance do ataque de magia, que não é com arma (nota 0116).
  const stored = storedElements(ctx, attackerToken, part.attackKind, options.spent);
  const defender = withDefenseAgainst(ctx, target, targetOf(ctx, target), part.attackKind, false);
  const rolled = options.first ? withBonusOnce(damage, part.bonusOnce) : damage;
  const around = attackCircumstances(ctx, attackerToken, target, reroll ? new Set(options.spent) : options.spent, { kind: 'spell', range: part.attackKind });
  if (!reroll) for (const id of around.used) options.spent.add(id);
  // Hex e Hunter's Mark também valem nos ataques de magia (nota 0063).
  const extra = targetDamageOf(ctx, 'tokenId' in user.link ? { tokenId: user.link.tokenId } : { characterId: user.link.characterId }, attackerToken, target);
  around.reminders.push(...extra.reminders);
  const d20 = reroll
    ? { input: { mode: reroll.of.mode, modifier: reroll.of.modifier }, advantage: reroll.of.advantage, disadvantage: reroll.of.disadvantage, reminders: [] }
    : withCircumstances(user.attackD20(effect.attackBonus, declared, { target, range: part.attackKind }), around);
  // Seeking: só o d20 muda; o resto do total (o modificador, os dados do Bless) fica.
  const again = reroll ? rollD20({ mode: reroll.of.mode, modifier: reroll.of.total - reroll.of.natural }, ctx.deps.rng) : undefined;
  // Ray of Enfeeblement (nota 0142): −1d8 no dano de quem conjura sob ele.
  const penaltyLog = createDamagePenaltyLog();
  let result = resolveAttack(
    {
      d20: d20.input,
      targetAc: defender.ac,
      rollDamage: withDamagePenalty(
        ctx,
        damagePenaltyOf(ctx, attackerToken, { weapon: false }),
        (critical, hit, natural) => {
          const groups = [...rollActionDamage(rolled, critical, shared.damageRng), ...(hit ? rollTargetDamage(ctx, [...extra.damage, ...stored], critical) : [])];
          // Overwhelming Strike (nota 0112): o 20 natural de um personagem que acerta.
          return { groups: hit && 'characterId' in user.link ? [...groups, ...natural20Groups(ctx, user.link.characterId, natural, groups)] : groups, bonus: 0 };
        },
        penaltyLog,
      ),
      defenses: defender.defenses,
      autoCritical: around.autoCritical.length > 0,
      // A magia que não afeta o alvo (Reflective Carapace; nota 0138): erra, sem a metade do dano.
      onMiss: options.unaffected ? undefined : part.onMiss,
      autoMiss: around.miss.length > 0 || options.unaffected !== undefined,
      rolled: again,
      noCritical: defender.critImmune,
    },
    ctx.deps.rng,
  );
  // Mirror Image (nota 0141): o acerto pode ir para uma duplicata (sem a metade do erro).
  const mirror = result.hit ? mirrorImage(ctx, playerId, attackerToken, target) : undefined;
  if (mirror?.diverted) result = { roll: result.roll, hit: false, critical: false };
  if (result.hit) for (const charge of stored) options.spent.add(charge.id);
  // No acerto, as condições entram direto (nota 0058).
  const entryId = ctx.deps.newId();
  let conditionNotes: string[] = [];
  const imposed: PatchOp[] = [];
  if (result.hit && part.onHitConditions.length > 0) {
    const done = imposeConditions(ctx, playerId, ledger, target, part.onHitConditions, { ...shared.timing, origin: linkOrigin(ctx, user.link), revealWith: entryId }, label);
    imposed.push(...done.ops);
    conditionNotes = done.notes.map((n) => `No acerto: ${n}`);
  }
  const proposals: PatchOp[] = [];
  let damageField: AttackEntry['damage'];
  if (result.damage && result.damage.groups.length > 0) {
    const proposalId = ctx.deps.newId();
    damageField = { groups: result.damage.groups.map(withRecordedDamageTerms), bonus: result.damage.bonus, total: result.damage.applied.total,
      defenses: damageNotes(result.damage.applied), proposalId, ...(penaltyLog.rolls.length ? { penaltyRolls: penaltyLog.rolls } : {}) };
    proposals.push(proposalOp(proposalId, entryId, target, result.damage.applied));
  }
  // O dano em quem acerta o monstro corpo a corpo (Corrosive Form; nota 0094).
  const contact = result.hit ? contactOnHit(ctx, playerId, target, attackerToken, part.attackKind, { entryId, visibility: 'public' }) : { ops: [], reminders: [] };
  proposals.push(...contact.ops);
  // Holy Aura (nota 0142): quem acertou corpo a corpo salva contra Cego.
  const retaliation = result.hit ? hitRetaliation(ctx, playerId, target, attackerToken, part.attackKind, 'public') : [];
  const retaliationReminders = result.hit ? retaliationNotes(ctx, target, attackerToken, part.attackKind) : [];
  const entry = ctx.appendChat({
    kind: 'attack_roll',
    id: entryId,
    at: ctx.deps.now(),
    authorId: playerId,
    attackerName: user.name,
    ...(attackerToken ? { attackerTokenId: attackerToken.id } : {}),
    range: part.attackKind,
    label,
    targetTokenId: target.id,
    targetName: target.name,
    visibility: 'public',
    mode: d20.input.mode,
    dice: result.roll.dice,
    ...recordedSheetDiceTerms(result.roll, d20.input.mode),
    ...modifierDiceFields(result.roll.steps),
    natural: result.roll.natural,
    modifier: d20.input.modifier,
    total: result.roll.total,
    critical: result.critical,
    fumble: result.roll.fumble,
    advantage: d20.advantage,
    disadvantage: d20.disadvantage,
    notes: [
      ...(reroll?.notes ?? []),
      ...(options.notes ?? []),
      ...(options.unaffected ?? []),
      ...shared.notes,
      ...autoCriticalNotes(result, around.autoCritical),
      ...around.miss.map((m) => `Erra sozinho: ${m}`),
      ...(!result.hit && result.damage ? ['Errou: metade do dano'] : []),
      ...(mirror?.notes ?? []),
      ...(result.damage ? penaltyLog.notes : []),
      ...conditionNotes,
    ].slice(0, 50),
    reminders: [...d20.reminders, ...defender.reminders, ...contact.reminders, ...retaliationReminders].slice(0, 50),
    hit: result.hit,
    ...(mirror?.dice ? { mirrorDice: mirror.dice } : {}),
    ...(options.reflectionDie ? { reflectionDie: options.reflectionDie } : {}),
    ...(damageField ? { damage: damageField } : {}),
    spellOf,
    ...(reroll ? { rerollOf: reroll.of.id } : {}),
  });
  return { entry, proposals: [...proposals, ...(mirror?.ops ?? [])], imposed: [...imposed, ...retaliation] };
}

/** Ataques de magia, um por alvo (pode repetir: dois raios no mesmo alvo), cada um com o próprio d20 e o próprio dano. */
function spellAttacks(ctx: SessionContext, playerId: string, options: Omit<SpellAttackShared, 'timing' | 'ledger'> & { targets: Token[]; link: SpellLink }): PatchOp[] {
  const { part, targets } = options;
  const shared: SpellAttackShared = { ...options, ledger: new ConditionLedger(ctx), timing: part.onHitConditions.length > 0 ? conditionTiming(ctx, part.conditionsEnd, options.link) : {} };
  const spent = new Set<string>();
  const ops: PatchOp[] = [];
  const proposals: PatchOp[] = [];
  const imposed: PatchOp[] = [];
  const reflect = reflections(ctx, options.effect.spellId, part.attackKind);
  for (const [index, target] of targets.entries()) {
    // Reflective Carapace (nota 0138): sem efeito no alvo; no 6, o ataque vai contra quem conjurou.
    const reflected = reflect(target);
    const done = spellAttack(ctx, playerId, shared, target, {
      first: index === 0, spent,
      ...(reflected ? { unaffected: [reflected.note], reflectionDie: reflected.die } : {}),
    });
    ops.push(done.entry);
    proposals.push(...done.proposals);
    imposed.push(...done.imposed);
    if (!reflected?.back) continue;
    const caster = options.user.tokenOn(target.mapId);
    if (!caster) continue;
    const back = spellAttack(ctx, playerId, shared, caster, { first: false, spent, notes: [`Refletida por ${target.name}`.slice(0, 200)] });
    ops.push(back.entry);
    proposals.push(...back.proposals);
    imposed.push(...back.imposed);
  }
  const combat = ctx.current.combat;
  const combatOps: PatchOp[] = combat && spent.size > 0 ? [ctx.replaceCombat({ ...combat, effects: combat.effects.filter((e) => !spent.has(e.id)) })] : [];
  return [...ops, ...proposals, ...combatOps, ...imposed];
}

/**
 * Seeking Spell (nota 0110): o ataque de magia que errou, com o d20 rolado de
 * novo contra o mesmo alvo. Uma entrada `attack_roll` nova, com `rerollOf`; no
 * acerto vêm o dano e as condições, como num ataque que acertou.
 */
export function seekSpellAttack(ctx: SessionContext, playerId: string, role: Role, of: AttackEntry, damageType: DamageType | undefined, notes: string[]): PatchOp[] {
  const spellOf = of.spellOf;
  const cast = spellOf ? ctx.current.chat.find((e) => e.id === spellOf.entryId) : undefined;
  if (cast?.kind !== 'spell_cast' || !cast.effect || !spellOf) throw violation('A magia não está mais no chat');
  const { effect } = cast;
  const part = effect.parts[spellOf.part];
  if (part?.kind !== 'attack') throw violation('Seeking Spell: só num ataque de magia');
  const user = spellUser(ctx, playerId, role, cast, effect);
  if (cast.concentration && !concentrationMatchesCast(user.concentration, effect.spellId, cast.id)) throw violation(`${user.name} não está mais concentrado em ${cast.spellName}`);
  const damage = spellDamageWith(part.damage, damageType);
  if (!damage) throw violation('Escolha o tipo de dano entre os da magia');
  const target = ctx.current.tokens[of.targetTokenId];
  if (!target) throw violation('O alvo não está mais no mapa');
  const reflection = spellReflectionOf(traitsOf(ctx, target), { spellId: effect.spellId, attackRange: part.attackKind });
  if (reflection) throw violation(`${reflection.name}: a magia não afeta ${target.name}`);
  // O bônus de uma rolagem só (Empowered Evocation) é do primeiro ataque da parte.
  const first = ctx.current.chat.find((e) => e.kind === 'attack_roll' && e.rerollOf === undefined && e.spellOf?.entryId === cast.id && e.spellOf.part === spellOf.part);
  const over = overchannelNow(ctx, cast);
  const shared: SpellAttackShared = {
    user,
    effect,
    part,
    label: of.label,
    spellOf,
    damage,
    declared: {},
    timing: part.onHitConditions.length > 0 ? conditionTiming(ctx, part.conditionsEnd, user.link) : {},
    ledger: new ConditionLedger(ctx),
    damageRng: over.max ? maximumDiceRng(ctx.deps.rng) : ctx.deps.rng,
    notes: over.note !== undefined ? [over.note] : [],
  };
  const spent = new Set<string>();
  const done = spellAttack(ctx, playerId, shared, target, { first: first?.id === of.id, spent, reroll: { of, notes } });
  const combat = ctx.current.combat;
  const consume = combat && spent.size ? [ctx.replaceCombat({ ...combat, effects: combat.effects.filter(e => !spent.has(e.id)) })] : [];
  return [done.entry, ...done.proposals, ...consume, ...done.imposed];
}

/**
 * O Overchannel na hora do efeito (nota 0110): o dano é máximo no turno em
 * que a magia foi conjurada. Fora do combate, vale, com nota para a mesa conferir.
 */
export function overchannelNow(ctx: SessionContext, cast: CastEntry): { max: boolean; note?: string } {
  const { overchannel } = cast;
  if (!overchannel) return { max: false };
  const combat = ctx.current.combat;
  const turnTokenId = combat?.combatants[combat.turn]?.tokenId;
  const offTurn = { max: false, note: 'Overchannel: fora do turno em que foi conjurada, dano normal' };
  if (combat && turnTokenId !== undefined) {
    const same = overchannel.turn?.round === combat.round && overchannel.turn.turnTokenId === turnTokenId;
    return same ? { max: true, note: 'Overchannel: dano máximo' } : offTurn;
  }
  if (overchannel.turn) return offTurn;
  return { max: true, note: 'Overchannel: dano máximo (fora do combate: confiram se é o turno em que foi conjurada)' };
}

/** Dano direto (Magic Missile): cada projétil rolado à parte contra o alvo dele, com as defesas, como proposta. */
function directDamage(
  ctx: SessionContext,
  playerId: string,
  options: { user: SpellUser; spellId: string; label: string; spellOf: SpellOf; damage: SpellDamage; targets: Token[]; bonusOnce: number | undefined; damageRng: Rng },
): PatchOp[] {
  const { user, label, spellOf, damage, targets } = options;
  const base = ctx.entryBase(playerId);
  const proposals: PatchOp[] = [];
  const reflect = reflections(ctx, options.spellId, undefined);
  const hit = (target: Token, groups: ReturnType<typeof rollActionDamage>, notes: string[]): Extract<ChatEntry, { kind: 'spell_damage' }>['results'][number] => {
    // A proteção continua nas conjurações seguintes até o ajuste expirar.
    const active = target.characterId ? ctx.current.characters[target.characterId]?.adjustments : target.spellEffects;
    for (const adjustment of active ?? []) {
      if (!adjustment.spell) continue;
      const defense = ctx.deps.spell(adjustment.spell.spellId);
      const profile = defense && spellReactionProfile(defense);
      if (profile?.kind === 'shield' && profile.negates.includes(options.spellId)) {
        return { targetTokenId: target.id, targetName: target.name, groups, total: 0,
          defenses: [...notes, (adjustment.name + ': sem dano').slice(0, 200)] };
      }
    }
    const defender = targetOf(ctx, target);
    const applied = applyDamage(defender.defenses, groups.map((g) => ({ amount: g.total, type: g.type })), ctx.deps.rng);
    const proposalId = worthProposing(ctx, target, applied) ? ctx.deps.newId() : undefined;
    if (proposalId) {
      proposals.push(proposalOp(proposalId, base.id, target, applied));
    }
    return {
      targetTokenId: target.id,
      targetName: target.name,
      groups,
      total: applied.total,
      defenses: [...notes, ...damageNotes(applied), ...defender.reminders].slice(0, 50),
      ...(proposalId ? { proposalId } : {}),
    };
  };
  const results = targets.flatMap((target, index) => {
    // Reflective Carapace (nota 0138): o projétil não afeta o alvo; no 6, vai em quem conjurou.
    const reflected = reflect(target);
    const groups = rollActionDamage(index === 0 ? withBonusOnce(damage, options.bonusOnce) : damage, false, options.damageRng).map(withRecordedDamageTerms);
    if (!reflected) return [hit(target, groups, [])];
    const caster = reflected.back ? options.user.tokenOn(target.mapId) : undefined;
    const missed = { targetTokenId: target.id, targetName: target.name, groups, total: 0, defenses: [reflected.note],
      ...(reflected.die ? { reflectionDie: reflected.die } : {}), ...(caster ? { duplicateDamage: true as const } : {}) };
    return caster ? [missed, hit(caster, groups, [`Refletido por ${target.name}`.slice(0, 200)])] : [missed];
  });
  return [ctx.appendChat({ kind: 'spell_damage', ...base, spellOf, casterName: user.name, label, visibility: 'public', results }), ...proposals];
}

/**
 * Reflective Carapace (nota 0138): por alvo, o traço que reflete a magia e o
 * dado rolado uma vez por uso (os raios e os projéteis no mesmo alvo dividem
 * a rolagem). `back`: no `reflectOn`, a magia vai para quem conjurou.
 */
function reflections(ctx: SessionContext, spellId: string, attackRange: 'melee' | 'ranged' | undefined): (target: Token) => { note: string; back: boolean; die?: AttackEntry['reflectionDie'] } | undefined {
  const rolled = new Map<string, { note: string; back: boolean } | undefined>();
  return (target) => {
    if (rolled.has(target.id)) return rolled.get(target.id);
    const reflection = spellReflectionOf(traitsOf(ctx, target), { spellId, attackRange });
    const roll = reflection ? ctx.deps.rng.roll(reflection.die) : undefined;
    const result =
      reflection && roll !== undefined
        ? { back: spellReflected(reflection, roll), note: `${reflection.name}: d${reflection.die} = ${roll}, ${spellReflected(reflection, roll) ? 'a magia volta para quem conjurou' : 'sem efeito'}`.slice(0, 200) }
        : undefined;
    rolled.set(target.id, result);
    // O resultado é compartilhado pelos projéteis, mas só o primeiro registra o dado.
    return result && reflection && roll !== undefined ? { ...result, die: { sides: reflection.die, value: roll } } : result;
  };
}
