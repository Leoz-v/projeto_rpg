import { withRecordedDamageTerms } from './damage-playback';
import { abilityModifier, creatureD20, criticalRuleNote, healingPotionMaximized, isHealingPotion, monsterProficiencyBonus, activityUsesAvailable, applyDamage, availableCharges, chargedItem, availableSpellSlots, damageNotes, multiplyDice, resolveAttack, spellAttackD20, isConsumed, itemActivities, itemActivityProblem, planActivityCosts, type Ability, type ConditionOrigin, type Item, itemSaveApplies, itemSaveDc, type ItemUse, itemUse, itemUseDamages, type ItemUsePart, rollActionDamage, type TurnExpiry, usedItemName } from 'rules-engine';
import { modifierDiceFields } from './d20-playback';
import { mirrorImage } from './spell-defenses';
import { damagePenaltyOf, withDamagePenalty, createDamagePenaltyLog } from './spell-modifiers';
import { spendUseCharges } from './item-charges';
import { homebrewAdvancement, homebrewTimedBuff, homebrewSlotRecovery, homebrewWeaponOil, type ChatEntry, type IntentData, MAX_ADJUSTMENTS, type PatchOp, type Role, type SessionCharacter, type Token, toPointer } from '../../shared/protocol';
import { destroyCreature, rollItemTable } from './item-wonders';
import { rollSaves, targetOf, withDefenseAgainst } from './attacks';
import { inventoryEntry } from './characters';
import { untilNextTurn } from './conditions';
import { type SessionContext, violation } from './context';
import { applyBuff, applyConditionPart, applyHealing, applyRestoration, ConditionLedger, imposeConditions } from './spell-effects';
import { proposalOp } from './proposals';
import { changeSpellSlot } from './spell-slots';
import { worthProposing } from './monster-damage';
import { campaignHomebrewRules, criticalRuleFor } from './homebrew-rules';

/** A origem das condições de um item: mágica, usada por um personagem (nota 0142). */
const ITEM_ORIGIN = { creatureType: 'humanoid', magical: true } as const;

/**
 * Usar um item consumível (nota 0074). Funções do executor da sessão
 * (`HostSession`), sobre o `SessionContext`. A cura e os efeitos entram
 * direto; o dano vira proposta para o mestre; a unidade usada sai do inventário.
 */

type SpellOf = { entryId: string; part: number };

export type ItemEffectUsing = {
  playerId: string;
  actor: { character: SessionCharacter } | { token: Token };
  name: string;
  targets: Token[];
  charges: number;
  magical?: boolean | undefined;
  forceMaxHealing?: boolean | undefined;
  healingMaxNote?: string | undefined;
  healingExtraNote?: string | undefined;
};

const itemActorName = (using: ItemEffectUsing) => 'character' in using.actor ? using.actor.character.name : using.actor.token.name;
function itemOrigin(ctx: SessionContext, using: ItemEffectUsing): ConditionOrigin {
  return 'character' in using.actor ? ITEM_ORIGIN : { magical: using.magical === true, creatureType: ctx.blockOf(using.actor.token)?.type };
}
function actorStats(ctx: SessionContext, using: ItemEffectUsing): { proficiencyBonus: number; modifier: (ability: Ability) => number } {
  if ('character' in using.actor) {
    const sheet = ctx.deps.characterSheet(using.actor.character);
    if (!sheet) throw violation('O personagem ainda não tem ficha');
    return { proficiencyBonus: sheet.proficiencyBonus, modifier: a => sheet.abilities[a].modifier };
  }
  const creature = ctx.blockOf(using.actor.token);
  if (!creature) throw violation('O NPC ainda não tem bloco');
  return { proficiencyBonus: monsterProficiencyBonus(creature.cr), modifier: a => abilityModifier(creature.abilities[a]) };
}

const effectUsing = (using: Using): ItemEffectUsing => ({
  playerId: using.playerId,
  actor: { character: using.character },
  name: using.name,
  targets: using.targets,
  charges: using.charges,
  ...(using.forceMaxHealing ? { forceMaxHealing: true } : {}),
  ...(using.healingMaxNote !== undefined ? { healingMaxNote: using.healingMaxNote } : {}),
  ...(using.healingExtraNote !== undefined ? { healingExtraNote: using.healingExtraNote } : {}),
});

interface Using {
  playerId: string;
  character: SessionCharacter;
  itemId: string;
  /** Nome exibido (o da variante). */
  name: string;
  entryId: string;
  targets: Token[];
  option: number | undefined;
  /** A arma do alvo que recebe os efeitos (Oil of Sharpness; nota 0116). */
  weaponId?: string | undefined;
  /** As cargas gastas no uso, para o dano por carga (Ring of the Ram; nota 0117). */
  charges: number;
  buffUntil?: TurnExpiry | undefined;
  forceMaxHealing?: boolean | undefined;
  healingMaxNote?: string | undefined;
  healingExtraNote?: string | undefined;
}

/**
 * Quem usa como alvo: um token dele (o do mapa na tela primeiro) ou, sem
 * token, um alvo só com o personagem, para beber uma poção fora do mapa.
 */
export function selfTarget(ctx: SessionContext, character: SessionCharacter): { token: Token; onMap: boolean } {
  const own = Object.values(ctx.current.tokens).filter((t) => t.characterId === character.id);
  const token = own.find((t) => t.mapId === ctx.current.activeMapId) ?? own[0];
  if (token) return { token, onMap: true };
  return {
    onMap: false,
    token: {
      id: character.id,
      mapId: character.id,
      name: character.name,
      position: { x: 0, y: 0 },
      size: 'medium',
      monsterId: null,
      image: null,
      ownerIds: [],
      characterId: character.id,
      hp: null,
      conditions: { active: [], exhaustion: 0 },
      spellEffects: [],
      concentration: null,
      uses: { spent: {}, lair: false },
      visionFeet: null,
      visionMode: null,
      visionStatuses: [],
      rotation: 0,
      elevation: 0,
      hidden: false,
      dead: false,
      summon: null,
      form: null,
      shift: null,
      mounted: null,
      underwater: false,
      resized: null,
    },
  };
}

/** Os alvos distintos: dois tokens do mesmo personagem são um alvo só. */
function distinctTargets(tokens: Token[]): Token[] {
  const seen = new Set<string>();
  return tokens.filter((t) => {
    const key = t.characterId ?? t.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function useItem(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'item.use'>): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  const { entry, index } = inventoryEntry(ctx, character, data.instanceId);
  const item: Item | undefined = ctx.deps.item(entry.itemId);
  const use: ItemUse | undefined = item ? itemUse(item, entry.variantId, data.activityId) : undefined;
  if (!item || !use) throw violation('Este item não tem um uso que a mesa resolva');
  const activity = data.activityId === undefined ? undefined : itemActivities(item, entry.variantId).find(row => row.id === data.activityId);
  if (activity) {
    const problem = itemActivityProblem(item, entry, activity);
    if (problem) throw violation(problem);
  }
  if (data.templateId !== undefined) {
    const template = ctx.current.templates[data.templateId];
    const source = template?.source;
    if (!use.area || !template || (role !== 'gm' && template.authorId !== playerId) || !source || !('instanceId' in source) || source.characterId !== character.id || source.instanceId !== entry.instanceId || source.activityId !== data.activityId) throw violation('Área não corresponde à atividade');
  }

  const extraCosts = activity?.costs?.length ? planActivityCosts(activity.costs, entry.instanceId, character.inventory,
    ctx.deps.characterSheet(character), character.spellSlotsSpent, character.resourcesSpent, id => ctx.deps.item(id)) : undefined;
  if (extraCosts?.problem) throw violation(extraCosts.problem);
  const self = data.self ? selfTarget(ctx, character) : undefined;
  const targets = distinctTargets([...(self ? [self.token] : []), ...data.targetTokenIds.map((id) => ctx.token(id))]);
  if (targets.length === 0) throw violation('Escolha pelo menos um alvo');
  if (use.targets === 'one' && targets.length > 1) throw violation(`${item.name}: um alvo só`);
  if (self && !self.onMap && itemUseDamages(use)) throw violation('Este item causa dano: ponha um token do personagem no mapa');
  // O efeito para sempre (Manuals e Tomes; nota 0147): só em quem usa.
  const permanent = use.parts.some((p) => p.kind === 'permanent');
  if (permanent && (!self || targets.length !== 1)) throw violation(`${item.name}: só em quem usa`);
  if (permanent && character.adjustments.length >= MAX_ADJUSTMENTS) throw violation('Ajustes demais no personagem');
  if (!activity && item.id.startsWith('homebrew_') && homebrewAdvancement(item) !== undefined) {
    // Jogadores podem adicionar itens do catálogo; ganhos permanentes exigem o mestre.
    ctx.requireGm(role);
    if (!ctx.deps.characterSheet(character)) throw violation('O personagem ainda não tem ficha');
  }

  // O perfil homebrew tem expiração obrigatória, nunca um efeito indefinido.
  // Valida alvo, combate e capacidade antes de consumir a unidade.
  const timed = !activity && item.id.startsWith('homebrew_') ? homebrewTimedBuff(item) : undefined;
  let buffUntil: TurnExpiry | undefined;
  const weaponOil = !activity && item.id.startsWith('homebrew_') ? homebrewWeaponOil(item) : undefined;
  if (timed || weaponOil !== undefined) {
    if (!self || targets.length !== 1) throw violation('Este efeito temporário só afeta quem usa');
    const combatant = ctx.current.combat?.combatants.find(c => ctx.current.tokens[c.tokenId]?.characterId === character.id);
    if (!combatant) throw violation('O efeito temporário exige quem usa no combate');
    buffUntil = untilNextTurn(ctx, timed?.duration === 'Até o fim do próximo turno' ? 'turn_end' : 'turn_start', combatant.tokenId);
    if (character.adjustments.filter(a => a.spell?.spellId !== item.id).length >= MAX_ADJUSTMENTS) throw violation('Ajustes demais no personagem');
  }
  if ((activity && use.parts.some(part => part.kind === 'recover_slot') || (!activity && item.id.startsWith('homebrew_') && homebrewSlotRecovery(item) !== undefined)) && (!self || targets.length !== 1)) {
    throw violation('A recuperação de espaço só afeta quem usa');
  }
  const options = use.parts.flatMap((p) => (p.kind === 'buff' ? p.options : []));
  if (options.length === 0 && data.option !== undefined) throw violation('Este item não tem opções');
  if (options.length > 0 && (data.option === undefined || !options[data.option])) throw violation('Escolha uma das opções do item');

  const base = ctx.entryBase(playerId);
  const name = activity ? usedItemName(item, entry.variantId) + ': ' + activity.name : usedItemName(item, entry.variantId);
  // As cargas do uso: fixas, ou à escolha até `maxCharges` (Ring of the Ram; nota 0117).
  const charges = data.charges ?? use.charges;
  if (data.charges !== undefined && (use.charges === undefined || use.maxCharges === undefined || data.charges < use.charges || data.charges > use.maxCharges)) {
    throw violation(use.maxCharges !== undefined ? `${item.name}: de ${use.charges ?? 1} a ${use.maxCharges} cargas` : `${item.name} não deixa escolher as cargas`);
  }
  if (charges !== undefined) {
    const source = chargedItem(item);
    if (!source || availableCharges(source.max, entry) < charges) throw violation('Cargas insuficientes');
  }
  const potionRule = campaignHomebrewRules(ctx).healingPotions;
  const potion = isHealingPotion(item, use);
  if (data.potionAction === 'action' && (!potion || potionRule !== 'bonus_roll_action_max')) {
    throw violation('Cura máxima por ação completa não está ativa para este item');
  }
  const forceMaxHealing = potion && healingPotionMaximized(potionRule, data.potionAction);
  const healingMaxNote = !forceMaxHealing
    ? undefined
    : potionRule === 'bonus_roll_action_max'
      ? 'Poção (ação completa): cura máxima'
      : 'Poção de cura: cura máxima';
  const healingExtraNote = potion && potionRule === 'bonus_roll_action_max' && !forceMaxHealing
    ? 'Poção (ação bônus): rolagem normal'
    : undefined;
  const using: Using = {
    playerId, character, itemId: item.id, name, entryId: base.id, targets, option: data.option, weaponId: data.weaponId, charges: charges ?? 1, buffUntil,
    ...(forceMaxHealing ? { forceMaxHealing: true } : {}),
    ...(healingMaxNote !== undefined ? { healingMaxNote } : {}),
    ...(healingExtraNote !== undefined ? { healingExtraNote } : {}),
  };
  // A arma escolhida (Oil of Sharpness; nota 0116): só no uso que age numa arma, conferida antes de gastar.
  const weaponRule = use.parts.find((p) => p.kind === 'buff' && p.weapon !== undefined);
  if (weaponRule?.kind === 'buff' && weaponRule.weapon) requireItemWeapon(ctx, weaponRule.weapon, targets, data.weaponId);
  else if (data.weaponId !== undefined) throw violation(`${item.name} não age numa arma`);
  if (weaponOil !== undefined) {
    // Não acumula óleos diferentes ou outros bônus de arma já ativos.
    if (character.adjustments.some(a => a.weapon === data.weaponId && a.spell?.spellId !== item.id &&
      a.effects.some(e => e.type === 'flat_bonus' && (e.target === 'attack.weapon' || e.target === 'damage.weapon')))) {
      throw violation('A arma já possui um bônus temporário');
    }
  }
  // O item que dá o efeito para sempre perde a magia: sai do inventário (nota 0147).
  const quantityCost = activity ? activity.quantity : Number(isConsumed(item) || permanent);
  const consumed = quantityCost > 0;
  if (entry.quantity < quantityCost) throw violation('Quantidade insuficiente');
  // A tabela do item (Wand of Wonder; nota 0147): a linha vai na entrada do uso.
  const tablePart = use.parts.find((p) => p.kind === 'table');
  const table = tablePart?.kind === 'table' ? rollItemTable(ctx, tablePart.dice, tablePart.rows) : undefined;
  const left = entry.quantity - quantityCost;
  const path = toPointer('characters', character.id, 'inventory', 'items', String(index));
  const used: ChatEntry = {
    kind: 'item_used',
    ...base,
    characterId: character.id,
    characterName: character.name,
    itemName: name.slice(0, 100),
    left,
    ...(activity?.uses ? { activityUses: { available: activityUsesAvailable(activity, entry) - 1, max: activity.uses.max } } : {}),
    ...(extraCosts?.statuses.length ? { costs: extraCosts.statuses.map(cost => ({ label: cost.label, amount: cost.amount, left: cost.available - cost.amount })) } : {}),
    ...(use.duration !== undefined ? { duration: use.duration } : {}),
    description: (item.description ?? name).slice(0, 6000),
    ...(table ? { table } : {}),
  };
  const spend: PatchOp[] = !consumed ? [] : [left > 0 ? { op: 'replace', path: `${path}/quantity`, value: left } : { op: 'remove', path }];
  if (activity?.uses) spend.push({ op: entry.activityUsesSpent === undefined ? 'add' : 'replace', path: path + '/activityUsesSpent',
    value: { ...entry.activityUsesSpent, [activity.id]: activity.uses.max - activityUsesAvailable(activity, entry) + 1 } });
  // As cargas do uso (nota 0102): sem cargas, recusa antes de agir.
  if (charges !== undefined) spend.push(...spendUseCharges(ctx, playerId, character, data.instanceId, charges));
  const first = [ctx.appendChat(used), ...spend];
  if (extraCosts?.slots) first.push({ op: 'replace', path: toPointer('characters', character.id, 'spellSlotsSpent'), value: extraCosts.slots });
  if (extraCosts?.resources) first.push({ op: 'replace', path: toPointer('characters', character.id, 'resourcesSpent'), value: extraCosts.resources });
  const removeMaterials = (): PatchOp[] => {
    if (!extraCosts?.materials.size) return [];
    const current = ctx.current.characters[character.id];
    if (!current) throw violation('Personagem não encontrado');
    const materials = extraCosts.materials;
    const items = current.inventory.items.flatMap(row => {
      const amount = materials.get(row.instanceId);
      if (amount === undefined) return [row];
      if (row.quantity < amount) throw violation('Material alterado');
      return row.quantity === amount ? [] : [{ ...row, quantity: row.quantity - amount }];
    });
    return [{ op: 'replace', path: toPointer('characters', character.id, 'inventory', 'items'), value: items }];
  };
  if (extraCosts || ((timed || activity) && use.parts.length > 1)) {
    // Cada parte observa o resultado da anterior; se falhar, nada é aplicado.
    return ctx.inSequence(first, [removeMaterials, ...use.parts.map((part, i) => () => {
      const current = ctx.current.characters[character.id];
      if (!current) throw violation('Personagem não encontrado');
      const refreshed = targets.map(target => ctx.current.tokens[target.id] ?? target);
      return resolvePart(ctx, { ...using, character: current, targets: refreshed }, part, { entryId: base.id, part: i });
    })]);
  }
  return [...first, ...use.parts.flatMap((part, i) => resolvePart(ctx, using, part, { entryId: base.id, part: i }))];
}

function resolvePart(ctx: SessionContext, using: Using, part: ItemUsePart, spellOf: SpellOf): PatchOp[] {
  const { playerId, targets } = using;
  const common = { casterName: using.character.name, label: using.name.slice(0, 100), spellOf, targets };
  switch (part.kind) {
    case 'heal':
    case 'restore':
    case 'condition':
      return resolveCommonItemPart(ctx, effectUsing(using), part, spellOf);
    case 'buff': {
      const option = using.option !== undefined ? part.options[using.option] : undefined;
      const label = option ? `${using.name}: ${option.label}` : using.name;
      return applyBuff(ctx, playerId, {
        ...common,
        name: label,
        effects: [...part.effects, ...(option?.effects ?? [])],
        endConditions: [],
        // O id do item no lugar do da magia: o mesmo item não se acumula, e o dono do personagem tira o efeito.
        link: { characterId: using.character.id, spellId: using.itemId },
        timing: { ...(using.buffUntil === undefined ? {} : { until: using.buffUntil }) },
        ...(part.weapon && using.weaponId !== undefined ? { weapon: using.weaponId } : {}),
      });
    }
    case 'permanent': {
      // Um ajuste permanente no personagem, com o nome do item (nota 0147).
      const adjustment = { id: ctx.deps.newId(), name: using.name.slice(0, 100), effects: part.effects };
      return [{ op: 'add', path: `${toPointer('characters', using.character.id, 'adjustments')}/-`, value: adjustment }];
    }
    case 'table':
      return resolveCommonItemPart(ctx, effectUsing(using), part, spellOf);
    case 'recover_slot':
      return recoverSlot(ctx, using, part.maxLevel);
    case 'attack':
    case 'damage':
    case 'save':
      return resolveCommonItemPart(ctx, effectUsing(using), part, spellOf);
  }
}


/** Dano sem salvaguarda (Potion of Poison), com as defesas de cada alvo, como proposta. */
function directDamage(ctx: SessionContext, using: ItemEffectUsing, part: Extract<ItemUsePart, { kind: 'damage' }>, spellOf: SpellOf): PatchOp[] {
  const base = ctx.entryBase(using.playerId);
  const proposals: PatchOp[] = [];
  const results = using.targets.map((target) => {
    const defender = targetOf(ctx, target);
    const groups = rollActionDamage(part.damage, false, ctx.deps.rng).map(withRecordedDamageTerms);
    const applied = applyDamage(defender.defenses, groups.map((g) => ({ amount: g.total, type: g.type })), ctx.deps.rng);
    const proposalId = worthProposing(ctx, target, applied) ? ctx.deps.newId() : undefined;
    if (proposalId !== undefined) {
      proposals.push(proposalOp(proposalId, base.id, target, applied));
    }
    return {
      targetTokenId: target.id,
      targetName: target.name,
      groups,
      total: applied.total,
      defenses: [...damageNotes(applied), ...defender.reminders].slice(0, 50),
      ...(proposalId !== undefined ? { proposalId } : {}),
    };
  });
  return [ctx.appendChat({ kind: 'spell_damage', ...base, spellOf, casterName: itemActorName(using), label: using.name.slice(0, 100), visibility: 'public', results }), ...proposals];
}

/** Salvaguarda dos alvos: o tipo da criatura pode dispensar a rolagem (Holy Water, Dust of Sneezing and Choking). */
function forcedSave(ctx: SessionContext, using: ItemEffectUsing, part: Extract<ItemUsePart, { kind: 'save' }>, spellOf: SpellOf): PatchOp[] {
  const { playerId } = using;
  const actorName = itemActorName(using);
  const dc = typeof part.dc === 'number' ? part.dc : itemSaveDc(part.dc, actorStats(ctx, using));
  const rolling: Token[] = [];
  const skipped: { targetTokenId: string; targetName: string; notes: string[] }[] = [];
  for (const target of using.targets) {
    const type = target.characterId !== null ? (ctx.current.characters[target.characterId] ? 'humanoid' : undefined) : ctx.creatureOf(target)?.creature.type;
    const applies = itemSaveApplies(part, type);
    if (applies === 'roll') rolling.push(target);
    else skipped.push({ targetTokenId: target.id, targetName: target.name, notes: [applies === 'unaffected' ? 'Não é afetado (tipo de criatura)' : 'Sucesso automático (tipo de criatura)'] });
  }
  const label = using.name.slice(0, 100);
  const ops: PatchOp[] = skipped.length > 0 ? [ctx.appendChat({ kind: 'spell_applied', ...ctx.entryBase(playerId), spellOf, casterName: actorName, label, results: skipped })] : [];
  if (rolling.length === 0) return ops;
  const [condition] = part.onFailConditions;
  const destroy = part.onFailDestroyed === true;
  const failure = { label, conditions: part.onFailConditions, ...("token" in using.actor ? { origin: itemOrigin(ctx, using) } : {}), ...(destroy ? { destroy: true as const } : {}) };
  // A fenda dos talismãs (nota 0147): estes tipos rolam com Desvantagem, à parte.
  const typeOf = (t: Token) => (t.characterId !== null ? 'humanoid' : ctx.creatureOf(t)?.creature.type);
  const disadvantaged = part.disadvantageTypes ? rolling.filter((t) => { const type = typeOf(t); return type !== undefined && part.disadvantageTypes?.includes(type) === true; }) : [];
  const groups = [rolling.filter((t) => !disadvantaged.includes(t)), disadvantaged].filter((g) => g.length > 0);
  const succeeded: Token[] = [];
  for (const group of groups) {
    const saves = rollSaves(ctx, playerId, {
      actorName,
      effect: { name: label, ability: part.ability, dc, damage: part.damage, onSuccess: part.onSuccess, conditions: part.onFailConditions },
      against: condition ? { condition } : undefined,
      targets: group,
      visibility: 'public',
      spellOf,
      ...(group === disadvantaged ? { declared: { disadvantage: true } } : {}),
      ...(part.onFailConditions.length > 0 || destroy ? { pending: { item: failure } } : {}),
    });
    ops.push(...saves.ops);
    succeeded.push(...saves.succeeded);
    if (saves.failed.length > 0) ops.push(...applyItemFailure(ctx, playerId, failure, saves.failed, saves.entryId));
  }
  // O dano só de quem passa (a fenda: 4d6 Psíquico), como proposta.
  if (part.successDamage && succeeded.length > 0) ops.push(...directDamage(ctx, { ...using, targets: succeeded }, { kind: 'damage', damage: part.successDamage }, spellOf));
  return ops;
}

/** As condições da falha contra um item, também quando o mestre aceita a falha que esperava a Resistência Lendária. */
export function applyItemFailure(
  ctx: SessionContext,
  playerId: string,
  item: { label: string; conditions: Extract<ItemUsePart, { kind: 'save' }>['onFailConditions']; endsOnDamage?: string | undefined; until?: TurnExpiry | undefined; destroy?: true | undefined; origin?: ConditionOrigin | undefined },
  failed: Token[],
  /** A salvaguarda (`save_roll`) cuja falha impõe, para desfazer (nota 0091). */
  fromSave: string,
): PatchOp[] {
  const ledger = new ConditionLedger(ctx);
  // A condição de um item mágico, posta por um personagem (Freedom of Movement, Protection from Evil and Good; nota 0142).
  const timing = { ...(item.endsOnDamage !== undefined ? { endsOnDamage: { entryId: item.endsOnDamage } } : {}), ...(item.until ? { until: item.until } : {}), fromSave, origin: item.origin ?? ITEM_ORIGIN };
  // A falha que destrói (a fenda dos talismãs, a Mace of Disruption; nota 0147).
  if (item.destroy) return failed.flatMap((target) => destroyCreature(ctx, playerId, target, item.label));
  return failed.flatMap((target) => imposeConditions(ctx, playerId, ledger, target, item.conditions, timing, item.label).ops);
}

/** A arma do único personagem alvo, corpo a corpo, não mágica e com o tipo de dano pedido (Oil of Sharpness; nota 0116). */
function requireItemWeapon(ctx: SessionContext, rule: NonNullable<Extract<ItemUsePart, { kind: 'buff' }>['weapon']>, targets: readonly Token[], weaponId: string | undefined): void {
  const [target] = targets;
  const holder = target && target.characterId !== null ? ctx.current.characters[target.characterId] : undefined;
  if (!holder || targets.length !== 1) throw violation('Escolha um personagem com a arma');
  const attack = ctx.deps.characterSheet(holder)?.attacks.find((a) => a.instanceId === weaponId);
  const entry = holder.inventory.items.find((i) => i.instanceId === weaponId);
  if (!attack || !entry || (attack.kind !== 'melee' && !rule.ranged)) throw violation(rule.ranged ? 'Escolha uma arma do alvo' : 'Escolha uma arma corpo a corpo do alvo');
  if (rule.nonmagical && entry.itemId !== attack.itemId) throw violation('A arma já é mágica');
  if (rule.damageTypes && !rule.damageTypes.includes(attack.damage.type)) throw violation('O tipo de dano da arma não serve');
}

/** Recupera o maior espaço de magia gasto até o círculo (Pearl of Power; nota 0116). */
function recoverSlot(ctx: SessionContext, using: Using, maxLevel: number): PatchOp[] {
  const { character } = using;
  const sheet = ctx.deps.characterSheet(character);
  if (!sheet) throw violation('O personagem ainda não tem ficha');
  const pools = availableSpellSlots(sheet.spellcasting, character.spellSlotsSpent);
  const level = pools.levels.filter((p) => p.level <= maxLevel && p.available < p.total).map((p) => p.level).sort((a, b) => b - a)[0];
  const pact = pools.pact && pools.pact.level <= maxLevel && pools.pact.available < pools.pact.total ? pools.pact : undefined;
  if (level === undefined && !pact) throw violation(`${using.name}: nenhum espaço de magia de até ${maxLevel}º círculo gasto`);
  const slot = level !== undefined && (!pact || level >= pact.level) ? { level } : ('pact' as const);
  return changeSpellSlot(ctx, using.playerId, 'gm', { kind: 'spell_slot.restore', data: { characterId: character.id, slot } });
}

/**
 * O ataque de um item (Iron Bands, Ring of the Ram; nota 0117): o d20 com o
 * bônus do item (ou o de quem usa), contra a CA do alvo; no acerto, o dano
 * (vezes as cargas, com `perCharge`) vira proposta e as condições entram.
 */
function itemAttack(ctx: SessionContext, using: ItemEffectUsing, part: Extract<ItemUsePart, { kind: 'attack' }>): PatchOp[] {
  const { playerId } = using;
  const stats = actorStats(ctx, using);
  const bonus = part.bonus ?? (part.bonusFrom ?? []).reduce((sum, b) => sum + ('ability' in b ? stats.modifier(b.ability) : stats.proficiencyBonus), 0);
  const actor = using.actor;
  const sheet = 'character' in actor ? ctx.deps.characterSheet(actor.character) : undefined;
  const ledger = new ConditionLedger(ctx);
  const ops: PatchOp[] = [];
  for (const target of using.targets) {
    // Só em alvos até o tamanho (Iron Bands: Enorme ou menor).
    if (part.maxSize !== undefined && SIZES.indexOf(target.size) > SIZES.indexOf(part.maxSize)) throw violation(`${using.name}: ${target.name} é grande demais`);
    const attackerToken = 'token' in actor ? actor.token : Object.values(ctx.current.tokens).find((t) => t.characterId === actor.character.id && t.mapId === target.mapId);
    const defender = withDefenseAgainst(ctx, target, targetOf(ctx, target), part.range, part.spell !== true);
    const d20 = sheet ? spellAttackD20(sheet, { ability: 'int', saveDc: 8, attack: { total: bonus, parts: [{ label: using.name, value: bonus }] } })
      : attackerToken ? creatureD20({ label: using.name, modifier: bonus }, ctx.conditionsOf(attackerToken), { kind: 'attack', attackKind: part.range }, {}, attackerToken.spellEffects)
      : (() => { throw violation('Atacante indisponível'); })();
    const damage = part.perCharge ? part.damage.map((d) => ({ ...d, dice: multiplyDice(d.dice, using.charges) })) : part.damage;
    // Ray of Enfeeblement (nota 0142): −1d8 no dano de quem usa.
    const penaltyLog = createDamagePenaltyLog();
    const critRule = criticalRuleFor(ctx, 'token' in actor);
    const critNote = criticalRuleNote(critRule);
    let result = resolveAttack(
      {
        d20: d20.input,
        targetAc: defender.ac,
        rollDamage: withDamagePenalty(ctx, damage.length > 0 ? damagePenaltyOf(ctx, attackerToken, { weapon: false }) : [], (critical) => ({ groups: damage.length > 0 ? rollActionDamage(damage, critical, ctx.deps.rng, critRule) : [], bonus: 0 }), penaltyLog),
        defenses: defender.defenses,
        noCritical: defender.critImmune,
      },
      ctx.deps.rng,
    );
    // Mirror Image (nota 0141): o acerto pode ir para uma duplicata.
    const mirror = result.hit ? mirrorImage(ctx, playerId, attackerToken, target) : undefined;
    if (mirror?.diverted) result = { roll: result.roll, hit: false, critical: false };
    const entryId = ctx.deps.newId();
    const proposals: PatchOp[] = [];
    let damageField: Extract<ChatEntry, { kind: 'attack_roll' }>['damage'];
    if (result.hit && result.damage && result.damage.groups.length > 0) {
      const proposalId = ctx.deps.newId();
      damageField = { groups: result.damage.groups, bonus: result.damage.bonus, total: result.damage.applied.total,
        defenses: damageNotes(result.damage.applied), proposalId, ...(penaltyLog.rolls.length ? { penaltyRolls: penaltyLog.rolls } : {}) };
      proposals.push(proposalOp(proposalId, entryId, target, result.damage.applied));
    }
    const imposed = result.hit && part.onHitConditions.length > 0 ? imposeConditions(ctx, playerId, ledger, target, part.onHitConditions, { origin: itemOrigin(ctx, using) }, using.name) : { ops: [], notes: [] };
    ops.push(
      ctx.appendChat({
        kind: 'attack_roll',
        id: entryId,
        at: ctx.deps.now(),
        authorId: playerId,
        attackerName: itemActorName(using),
        ...(attackerToken ? { attackerTokenId: attackerToken.id } : {}),
        range: part.range,
        label: using.name.slice(0, 100),
        targetTokenId: target.id,
        targetName: target.name,
        visibility: 'public',
        mode: d20.input.mode,
        dice: result.roll.dice,
        ...modifierDiceFields(result.roll.steps),
        natural: result.roll.natural,
        modifier: d20.input.modifier,
        total: result.roll.total,
        critical: result.critical,
        fumble: result.roll.fumble,
        advantage: d20.advantage,
        disadvantage: d20.disadvantage,
        notes: [...(part.perCharge ? [`${using.charges} carga(s)`] : []), ...(result.critical && critNote !== undefined ? [critNote] : []), ...(mirror?.notes ?? []), ...(damageField ? penaltyLog.notes : []), ...imposed.notes.map((n) => `No acerto: ${n}`)].slice(0, 50),
        reminders: [...d20.reminders, ...defender.reminders].slice(0, 50),
        hit: result.hit,
        ...(mirror?.dice ? { mirrorDice: mirror.dice } : {}),
        ...(damageField ? { damage: damageField } : {}),
      }),
      ...proposals,
      ...imposed.ops,
      ...(mirror?.ops ?? []),
    );
  }
  return ops;
}

/** Partes sem dependências exclusivas da ficha de personagem, compartilhadas pelos NPCs. */
export function resolveCommonItemPart(ctx: SessionContext, using: ItemEffectUsing, part: ItemUsePart, spellOf: SpellOf): PatchOp[] {
  const common = { casterName: itemActorName(using), label: using.name.slice(0, 100), spellOf, targets: using.targets };
  switch (part.kind) {
    case 'heal':
      return applyHealing(ctx, using.playerId, {
        ...common,
        healing: part.dice,
        temporary: part.temporary === true,
        endConditions: [],
        ...(using.forceMaxHealing ? { forceMax: true } : {}),
        ...(using.healingMaxNote !== undefined ? { maxNote: using.healingMaxNote } : {}),
        ...(using.healingExtraNote !== undefined ? { extraNote: using.healingExtraNote } : {}),
      });
    case 'restore': return applyRestoration(ctx, using.playerId, { ...common, conditions: part.conditions, exhaustion: part.exhaustion });
    case 'condition': return applyConditionPart(ctx, using.playerId, { ...common, conditions: part.conditions, timing: 'token' in using.actor ? { origin: itemOrigin(ctx, using) } : {} });
    case 'attack': return itemAttack(ctx, using, part);
    case 'damage': return directDamage(ctx, using, part, spellOf);
    case 'save': return forcedSave(ctx, using, part, spellOf);
    case 'table': return [];
    default: throw violation('Parte da atividade exige ficha de personagem');
  }
}

const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'] as const;
