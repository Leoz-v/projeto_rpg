import { resolveCommonItemPart } from './items';
import { requireCombatTargets } from './combat-targets';
import { rollItemTable } from './item-wonders';
import { singleTest } from './roll-advantage';
import { activityUsesAvailable, healingPotionMaximized, isHealingPotion, itemActivities, itemActivityProblem, itemUse, npcActivityUnsupported, planNpcActivityCosts, npcScrollReading, scrollOf, creatureD20, rollD20, d20StepNotes, npcItemCastingSupported, npcItemCastingProblems, npcItemCaster, npcItemSpellChoices, isConsumed, npcAccessorySaveEffects, npcAccessoryPassiveEffects, npcArmorDefinition, npcArmorActive, npcWeaponAttack, npcWeaponDefinition, npcHealingUse, npcAccessoryDefenses, npcAccessoryActive, usedItemName, hasActivityUses, chargedItem, MAX_ATTUNED_ITEMS, type Inventory, type InventoryEntry } from 'rules-engine';
import { homebrewRestoration, MAX_SAVE_TARGETS, toPointer, type IntentData, type PatchOp, type Role, type Token } from '../../shared/protocol';
import { type SessionContext, notAllowed, violation } from './context';
import { makeAttack } from './attacks';
import { castNpcItemSpell } from './casting';
import { npcArmorCastBlocked } from './token-block';
import { changeNpcCharges } from './npc-charge-state';
import { createEnvironmentRollBudget, recordDice } from './environment-rolls';
import { modifierDiceFields, recordedSheetDiceTerms } from './d20-playback';
import { applyHealing, applyRestoration } from './spell-effects';
import { healingBlocked } from './monster-damage';
import { mutateInventoryContainers } from './containers';
import { transferItem, transferCoins, validateTransferredInventory } from './inventory-transfer';
import { campaignHomebrewRules } from './homebrew-rules';

const empty = (): Inventory => ({ items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } });

/** Conserva aprovações apenas para as instâncias que continuam na raiz. */
export function inventoryValue(previous: Token['npcInventory'], revision: number, inventory: Inventory, ids = previous?.defensiveItemIds ?? [], proficientIds = previous?.weaponProficientIds ?? []): NonNullable<Token['npcInventory']> {
  const defensiveItemIds = ids.filter(id => inventory.items.some(entry => entry.instanceId === id));
  const weaponProficientIds = proficientIds.filter(id => inventory.items.some(entry => entry.instanceId === id));
  const selected = previous?.armorLoadout;
  const active = (id: string | null) => inventory.items.some(entry => entry.instanceId === id && entry.equipped && entry.quantity === 1 && !entry.pact) ? id : null;
  const armorId = active(selected?.armorId ?? null);
  const shieldId = active(selected?.shieldId ?? null);
  const armorLoadout = selected ? { armorId, shieldId, ...(armorId !== null && selected.armorTrained !== undefined ? { armorTrained: selected.armorTrained } : {}), ...(shieldId !== null && selected.shieldTrained !== undefined ? { shieldTrained: selected.shieldTrained } : {}) } : undefined;
  const saveItemIds = (previous?.saveItemIds ?? []).filter(id => inventory.items.some(entry => entry.instanceId === id));
  const passiveItemIds = (previous?.passiveItemIds ?? []).filter(id => inventory.items.some(entry => entry.instanceId === id));
  const scrollPermissions = (previous?.scrollPermissions ?? []).filter(row => inventory.items.some(entry => entry.instanceId === row.instanceId));
  return { revision, inventory, ...(defensiveItemIds.length ? { defensiveItemIds } : {}), ...(weaponProficientIds.length ? { weaponProficientIds } : {}), ...(armorLoadout ? { armorLoadout } : {}), ...(saveItemIds.length ? { saveItemIds } : {}), ...(passiveItemIds.length ? { passiveItemIds } : {}), ...(scrollPermissions.length ? { scrollPermissions } : {}) };
}

/** Inventário da instância, separado das ações e atributos do bloco. */
export function mutateNpcInventory(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'npc.inventory'>): PatchOp[] {
  const { root, token } = ctx.npcSheet(data.tokenId);
  if (role !== 'gm' && !token.ownerIds.includes(playerId)) throw notAllowed('Você não controla este token');
  if (token.characterId !== null || token.monsterId === null || token.summon !== null) throw violation('Inventário disponível para NPCs independentes não invocados');
  if (token.form || token.shift) throw violation('Inventário indisponível durante transformação');
  const current = token.npcInventory;
  if ((current?.revision ?? 0) !== data.expectedRevision) throw violation('Inventário alterado; revise a versão atual');
  const action = data.action;
  if (root === 'storedNpcs' && !['add', 'remove', 'update', 'currency', 'container.open', 'container.close',
    'container.move', 'container.transfer', 'container.coins', 'armor.select', 'passive.approve', 'save.approve',
    'defense.approve', 'scroll.approve', 'weapon.proficiency'].includes(action.kind)) {
    throw violation('Coloque o NPC no mapa para usar ou transferir itens.');
  }
  let inventory = structuredClone(current?.inventory ?? empty());
  const patch = (next: Inventory, ids = current?.defensiveItemIds ?? []): PatchOp => ({ op: 'add', path: toPointer(root, token.id, 'npcInventory'), value: inventoryValue(current, data.expectedRevision + 1, validateTransferredInventory(next), ids) });
  if (action.kind === 'activity.uses' || action.kind === 'activity.use') {
    const entry = inventory.items.find(row => row.instanceId === action.instanceId);
    const item = entry && ctx.deps.item(entry.itemId);
    const activity = item && itemActivities(item, entry.variantId).find(row => row.id === action.activityId);
    if (!entry || !item || !activity || ctx.deps.itemProblems(entry).length) throw violation('Atividade de item inválida');
    if (action.kind === 'activity.uses') {
      ctx.requireGm(role);
      if (!activity.uses || entry.quantity !== 1 || action.available > activity.uses.max || activityUsesAvailable(activity, entry) !== action.expectedAvailable) throw violation('Saldo alterado ou inválido');
      entry.activityUsesSpent = Object.fromEntries(Object.entries(entry.activityUsesSpent ?? {}).filter(([id]) => id !== activity.id));
      if (action.available < activity.uses.max) entry.activityUsesSpent[activity.id] = activity.uses.max - action.available;
      return [patch(inventory)];
    }
    if (token.dead || !token.hp || token.hp.damage >= token.hp.max || ctx.conditionsOf(token).conditions.has('incapacitated')) throw violation('NPC sem condições de usar item');
    const creature = ctx.blockOf(token);
    if (!creature || entry.pact) throw violation('Atividade indisponível para este NPC');
    const problem = npcActivityUnsupported(activity) ?? itemActivityProblem(item, entry, activity);
    if (problem) throw violation(problem);
    const { use } = activity;
    const selected = requireCombatTargets(ctx, playerId, role, action.targetTokenIds, { tokenId: token.id });
    const found = [...(action.self ? [token] : []), ...selected];
    const targets = [...new Map(found.map(target => [target.characterId ?? target.id, target])).values()];
    if (!targets.length || targets.length > MAX_SAVE_TARGETS || targets.some(target => target.mapId !== token.mapId) || (use.targets === 'one' && targets.length !== 1)) throw violation('Alvos inválidos');
    const charges = action.charges ?? use.charges;
    if (action.charges !== undefined && (use.charges === undefined || use.maxCharges === undefined || action.charges < use.charges || action.charges > use.maxCharges)) throw violation('Custo de cargas inválido');
    const costs = planNpcActivityCosts(activity, entry, inventory, creature, token.uses, id => ctx.deps.item(id));
    if (costs.problem) throw violation(costs.problem);
    const notes: string[] = costs.statuses.map(cost => cost.label + ': gastou ' + String(cost.amount) + ', restam ' + String(cost.available - cost.amount));
    if (activity.uses) {
      const available = activityUsesAvailable(activity, entry) - 1;
      entry.activityUsesSpent = { ...entry.activityUsesSpent, [activity.id]: activity.uses.max - available };
      notes.push('Usos da atividade: ' + String(available) + '/' + String(activity.uses.max));
    }
    const spent = charges === undefined ? { notes: [] } : changeNpcCharges(ctx, inventory, entry, charges, 'spend');
    notes.push(...spent.notes);
    if (activity.quantity > 0) {
      entry.quantity -= activity.quantity;
      if (entry.quantity === 0) inventory.items = inventory.items.filter(row => row.instanceId !== entry.instanceId);
      notes.push('Unidades consumidas: ' + String(activity.quantity));
    }
    inventory.items = inventory.items.flatMap(row => {
      const amount = costs.materials.get(row.instanceId);
      return amount === undefined ? [row] : amount === row.quantity ? [] : [{ ...row, quantity: row.quantity - amount }];
    });
    const name = (usedItemName(item, entry.variantId) + ': ' + activity.name).slice(0, 100);
    const base = ctx.entryBase(playerId);
    const table = use.parts.find(part => part.kind === 'table');
    const result = table?.kind === 'table' ? rollItemTable(ctx, table.dice, table.rows) : undefined;
    if (result) {
      notes.push('Tabela: ' + String(result.roll));
      for (let offset = 0; offset < result.text.length; offset += 200) notes.push(result.text.slice(offset, offset + 200));
      if (result.sub) {
        notes.push('Sub-rolagem: ' + String(result.sub.roll));
        for (let offset = 0; offset < result.sub.text.length; offset += 200) notes.push(result.sub.text.slice(offset, offset + 200));
      }
    }
    const tableRolls = result ? [result, ...(result.sub ? [result.sub] : [])].flatMap(row => row.rolls?.length ? [{ rolls: row.rolls, total: row.roll, ...(row.diceTerms ? { diceTerms: row.diceTerms } : {}) }] : []) : [];
    const inventoryRolls = [...(spent.roll ? [spent.roll] : []), ...tableRolls];
    const first: PatchOp[] = [patch(inventory), ctx.appendChat({ kind: 'monster_action', ...base, tokenId: token.id, monsterName: token.name,
      actionName: name, notes: notes.map(note => note.slice(0, 200)).slice(0, 50), privateInventory: true, ...(inventoryRolls.length ? { inventoryRolls } : {}) })];
    if (costs.spent !== token.uses.spent) first.push({ op: 'replace', path: toPointer('tokens', token.id, 'uses', 'spent'), value: costs.spent });
    return ctx.inSequence(first, use.parts.map((part, index) => () => resolveCommonItemPart(ctx, { playerId, actor: { token: ctx.token(token.id) }, name,
      targets: targets.map(target => ctx.token(target.id)), charges: charges ?? 1, magical: item.kind === 'magic_item' }, part, { entryId: base.id, part: index })));
  }
  if (action.kind === 'item.charges') {
    ctx.requireGm(role);
    const entry = inventory.items.find(e => e.instanceId === action.instanceId);
    if (!entry) throw violation('Item não encontrado na raiz');
    const { notes, roll } = changeNpcCharges(ctx, inventory, entry, action.amount, action.change);
    return [patch(inventory), ctx.appendChat({ kind: 'monster_action', ...ctx.entryBase(playerId), tokenId: token.id,
      monsterName: token.name, actionName: 'Cargas de item', privateInventory: true, notes,
      ...(roll ? { inventoryRolls: [roll] } : {}) })];
  }
  if (action.kind === 'scroll.read') {
    if (token.dead || !token.hp || token.hp.damage >= token.hp.max || ctx.conditionsOf(token).conditions.has('incapacitated')) throw violation('NPC sem condições de conjurar');
    const creature = ctx.blockOf(token);
    const entry = inventory.items.find(e => e.instanceId === action.instanceId);
    const item = entry ? ctx.deps.item(entry.itemId) : undefined;
    const spell = entry?.spellId ? ctx.deps.spell(entry.spellId) : undefined;
    const permission = current?.scrollPermissions?.find(row => row.instanceId === action.instanceId);
    const reading = creature && entry ? npcScrollReading(creature, entry, item, spell, permission) : undefined;
    if (!creature || !entry || !item || !spell || !reading || ctx.deps.itemProblems(entry).length) throw violation('Pergaminho inválido ou sem elegibilidade confirmada pelo mestre');
    if (npcArmorCastBlocked(creature, token, id => ctx.deps.item(id))) throw violation('Armadura sem treinamento impede conjuração');
    const itemName = usedItemName(item, entry.variantId).slice(0, 100);
    if (entry.quantity === 1) inventory.items = inventory.items.filter(e => e.instanceId !== entry.instanceId);
    else entry.quantity--;
    const costs = [patch(inventory)];
    const notes = ['Pergaminho consumido.'];
    if (reading.checkDc !== undefined) {
      const { roll: check, ops } = singleTest(ctx, token,
        creatureD20({ label: 'Atributo de conjuração', modifier: reading.modifier }, ctx.conditionsOf(token), { kind: 'check' }, {}, token.spellEffects));
      costs.push(...ops);
      const recorded = recordDice(ctx.deps.rng);
      const result = rollD20({ ...check.input, dc: reading.checkDc }, recorded.rng);
      const terms = recordedSheetDiceTerms(result, check.input.mode);
      // Match the PC playback order: final d20s, then bonus/penalty faces. Replaced d20s are carried by the terms.
      const physical = terms.diceTerms
        ? [...result.dice.map(value => ({ sides: 20, value })), ...(modifierDiceFields(result.steps).modifierDice ?? []).flatMap(group => group.rolls)]
        : recorded.rolls;
      const playback = createEnvironmentRollBudget().roll({ rolls: physical, total: result.total });
      const scrollRoll = playback ? { ...playback, ...terms } : undefined;
      const success = result.success === true;
      costs.push(ctx.appendChat({ kind: 'monster_action', ...ctx.entryBase(playerId), tokenId: token.id, monsterName: token.name, actionName: ('Teste de pergaminho: ' + spell.name).slice(0, 100),
        ...(scrollRoll ? { scrollRoll } : {}), notes: [
        `CD ${reading.checkDc} · dados ${result.dice.join(', ')} · modificador ${check.input.modifier} · total ${result.total} · ${success ? 'Sucesso' : 'Falha: pergaminho perdido'}`,
        ...check.advantage.map(reason => ('Vantagem: ' + reason).slice(0, 200)),
        ...check.disadvantage.map(reason => ('Desvantagem: ' + reason).slice(0, 200)),
        ...d20StepNotes(result.steps), ...check.reminders,
      ].map(note => note.slice(0, 200)).slice(0, 50) }));
      if (!success) return costs;
    }
    return castNpcItemSpell(ctx, playerId, token, { known: { spellId: spell.id, ability: reading.ability, modifier: reading.modifier, saveDc: reading.saveDc, attackBonus: reading.attackBonus, level: spell.level, noConcentration: false }, spell, cr: creature.cr }, { itemName, notes }, costs);
  }
  if (action.kind === 'item.cast') {
    if (token.dead || !token.hp || token.hp.damage >= token.hp.max || ctx.conditionsOf(token).conditions.has('incapacitated')) throw violation('NPC sem condições de conjurar');
    const creature = ctx.blockOf(token);
    const entry = inventory.items.find(e => e.instanceId === action.instanceId);
    const item = entry ? ctx.deps.item(entry.itemId) : undefined;
    if (!creature || !entry || !item || !npcItemCastingSupported(item) || ctx.deps.itemProblems(entry).length) throw violation('Item não conjura magias suportadas para NPC');
    const problem = npcItemCastingProblems(item, entry, creature)[0];
    if (problem) throw violation(problem);
    const known = item.casting.spells.find(s => s.spellId === action.spellId);
    const spell = ctx.deps.spell(action.spellId);
    const choice = spell && npcItemSpellChoices(item, spell.id, spell.level).find(c => c.charges === action.charges);
    if (!known || !spell || !choice) throw violation('Magia ou custo de cargas inválido');
    const consumed = isConsumed(item);
    if (!consumed && npcArmorCastBlocked(creature, token, id => ctx.deps.item(id))) throw violation('Armadura sem treinamento impede conjuração');
    const itemName = usedItemName(item, entry.variantId).slice(0, 100);
    const caster = npcItemCaster(creature, item);
    const { notes, roll } = item.charges ? changeNpcCharges(ctx, inventory, entry, choice.charges, 'spend') : { notes: [] };
    if (consumed) {
      if (entry.quantity === 1) inventory.items = inventory.items.filter(e => e.instanceId !== entry.instanceId);
      else entry.quantity--;
      notes.push('Item consumido.');
    }
    if (spell.concentration && known.noConcentration) notes.push('Sem Concentração');
    const costs = item.charges && choice.charges > 0 || consumed ? [patch(inventory)] : [];
    return castNpcItemSpell(ctx, playerId, token, {
      known: { spellId: spell.id, ...caster, level: choice.level, noConcentration: known.noConcentration === true, ...(known.note !== undefined ? { note: known.note } : {}) },
      spell, cr: creature.cr,
    }, { itemName, notes, ...(roll ? { chargeRoll: roll } : {}) }, costs);
  }
  if (action.kind === 'weapon.attack') {
    if (token.dead || !token.hp || token.hp.damage >= token.hp.max || ctx.conditionsOf(token).conditions.has('incapacitated')) throw violation('NPC sem condições de atacar');
    if (role !== 'gm' && action.visibility === 'gm') throw notAllowed('Apenas o mestre pode fazer ataque secreto de NPC');
    const target = ctx.token(action.targetTokenId);
    if (target.id === token.id || target.mapId !== token.mapId || (role !== 'gm' && target.hidden)) throw violation('Alvo inválido');
    const creature = ctx.blockOf(token);
    const entry = inventory.items.find(e => e.instanceId === action.instanceId);
    const item = entry ? ctx.deps.item(entry.itemId) : undefined;
    const proficient = current?.weaponProficientIds?.includes(action.instanceId) ?? false;
    const lookup = (id: string) => ctx.deps.item(id);
    const definition = entry && item ? npcWeaponDefinition(entry, item, lookup) : undefined;
    const attack = creature && entry && item ? npcWeaponAttack(creature, entry, item, proficient, action.twoHanded, action.mode, lookup) : undefined;
    if (!attack || !entry || !definition || !creature || ctx.deps.itemProblems(entry).length) throw violation('Arma de NPC não suportada, não equipada ou sem sintonização exigida');
    const weapon = definition.weapon;
    const distance = ctx.distanceBetween(token, target);
    const ranged = attack.attackKind === 'ranged';
    if (distance === undefined || distance > (ranged ? attack.longRange ?? 0 : attack.reach ?? 5)) throw violation('Alvo fora do alcance da arma');
    const disadvantages: string[] = [];
    if (ranged && distance > (attack.range ?? 0)) disadvantages.push('Alcance longo');
    if (weapon.properties.includes('heavy') && (ranged ? creature.abilities.dex : creature.abilities.str) < 13) disadvantages.push('Arma Pesada: ' + (ranged ? 'Destreza' : 'Força') + ' inferior a 13');
    // Para outros inimigos próximos, visão/hostilidade ficam com o mestre.
    const targetConditions = ctx.conditionsOf(target).conditions;
    if (ranged && distance <= 5 && !target.dead && !targetConditions.has('incapacitated') && !targetConditions.has('blinded') && !ctx.conditionsOf(token).conditions.has('invisible')) disadvantages.push('Ataque à distância contra alvo adjacente');
    const notes: string[] = definition.manual ? ['Outras propriedades mágicas desta arma: adjudicação pelo mestre'] : [];
    const costs: PatchOp[] = [];
    if (ranged && weapon.ammunition) {
      const ammo = inventory.items.find(e => e.itemId === weapon.ammunition && e.quantity > 0 && !e.attuned && !e.pact && !ctx.deps.itemProblems(e).length);
      if (!ammo) throw violation('Sem munição compatível no inventário principal');
      if (ammo.quantity === 1) inventory.items = inventory.items.filter(e => e.instanceId !== ammo.instanceId);
      else ammo.quantity -= 1;
      notes.push('Munição gasta: ' + (ctx.deps.item(ammo.itemId)?.name ?? ammo.itemId));
      costs.push(patch(inventory));
    } else if (ranged && weapon.properties.includes('thrown')) {
      inventory.items = inventory.items.filter(e => e.instanceId !== entry.instanceId);
      notes.push('Arma arremessada: fora do inventário; recuperação pelo mestre');
      costs.push(patch(inventory));
    }
    return makeAttack(ctx, playerId, role, { attacker: { tokenId: token.id, actionId: attack.id }, targetTokenId: target.id, visibility: action.visibility, ...(action.advantage !== undefined ? { advantage: action.advantage } : {}), ...(action.disadvantage !== undefined ? { disadvantage: action.disadvantage } : {}) }, undefined, undefined, undefined, { action: attack, disadvantages, costs, notes, weaponIds: [entry.itemId, entry.baseItemId] });
  }
  if (action.kind === 'use.heal') {
    if (token.dead || !token.hp || ctx.conditionsOf(token).conditions.has('incapacitated')) throw violation('NPC sem condições de usar item');
    const blocked = healingBlocked(ctx, token);
    if (blocked) throw violation(blocked + ': não recupera PV');
    const index = inventory.items.findIndex(entry => entry.instanceId === action.instanceId);
    const entry = inventory.items[index];
    const item = entry ? ctx.deps.item(entry.itemId) : undefined;
    const part = item && entry ? npcHealingUse(item, entry.variantId) : undefined;
    if (!entry || !item || !part || ctx.deps.itemProblems(entry).length) throw violation('Este item não tem cura simples suportada para NPC');
    const potionRule = campaignHomebrewRules(ctx).healingPotions;
    const potion = isHealingPotion(item, itemUse(item, entry.variantId));
    if (action.potionAction === 'action' && (!potion || potionRule !== 'bonus_roll_action_max')) {
      throw violation('Cura máxima por ação completa não está ativa para este item');
    }
    const forceMax = potion && healingPotionMaximized(potionRule, action.potionAction);
    const maxNote = !forceMax ? undefined : potionRule === 'bonus_roll_action_max' ? 'Poção (ação completa): cura máxima' : 'Poção de cura: cura máxima';
    const extraNote = potion && potionRule === 'bonus_roll_action_max' && !forceMax ? 'Poção (ação bônus): rolagem normal' : undefined;
    const name = usedItemName(item, entry.variantId).slice(0, 100);
    const base = ctx.entryBase(playerId);
    const left = entry.quantity - 1;
    if (left === 0) inventory.items.splice(index, 1); else entry.quantity = left;
    return [
      patch(inventory),
      ctx.appendChat({ kind: 'monster_action', ...base, tokenId: token.id, monsterName: token.name, actionName: name, target: { tokenId: token.id, name: token.name }, notes: [`Item consumido; restante: ${left}`] }),
      ...applyHealing(ctx, playerId, {
        casterName: token.name,
        label: name,
        spellOf: { entryId: base.id, part: 0 },
        healing: part.dice,
        temporary: part.temporary === true,
        endConditions: [],
        targets: [token],
        ...(forceMax ? { forceMax: true } : {}),
        ...(maxNote !== undefined ? { maxNote } : {}),
        ...(extraNote !== undefined ? { extraNote } : {}),
      }),
    ];
  }
  if (action.kind === 'use.restore') {
    if (token.dead || !token.hp || token.hp.damage >= token.hp.max || ctx.conditionsOf(token).conditions.has('incapacitated')) throw violation('NPC sem condições de usar item');
    const index = inventory.items.findIndex(entry => entry.instanceId === action.instanceId);
    const entry = inventory.items[index];
    const item = entry ? ctx.deps.item(entry.itemId) : undefined;
    const part = item?.id.startsWith('homebrew_') ? homebrewRestoration(item) : undefined;
    if (!entry || !item || !part || ctx.deps.itemProblems(entry).length) throw violation('Este item não tem restauração homebrew suportada para NPC');
    const name = usedItemName(item, entry.variantId).slice(0, 100);
    const base = ctx.entryBase(playerId);
    const left = entry.quantity - 1;
    if (left === 0) inventory.items.splice(index, 1); else entry.quantity = left;
    return [patch(inventory), ctx.appendChat({ kind: 'monster_action', ...base, tokenId: token.id, monsterName: token.name,
      actionName: name, target: { tokenId: token.id, name: token.name }, notes: [`Item consumido; restante: ${left}`] }),
      ...applyRestoration(ctx, playerId, { casterName: token.name, label: name, spellOf: { entryId: base.id, part: 0 },
        conditions: part.conditions, exhaustion: part.exhaustion, targets: [token] })];
  }
  if (ctx.current.combat) throw violation('Organize o inventário fora de combate');
  if (action.kind === 'scroll.approve') {
    ctx.requireGm(role);
    const entry = inventory.items.find(e => e.instanceId === action.instanceId);
    const creature = ctx.blockOf(token);
    const item = entry ? ctx.deps.item(entry.itemId) : undefined;
    const spell = entry?.spellId ? ctx.deps.spell(entry.spellId) : undefined;
    if (!entry) throw violation('Item não encontrado na raiz');
    const permission = action.permission ? { instanceId: action.instanceId, ...action.permission } : undefined;
    if (permission && (!creature || !scrollOf(item, entry.variantId) || !npcScrollReading(creature, entry, item, spell, permission) || ctx.deps.itemProblems(entry).length)) throw violation('Pergaminho inválido');
    const permissions = (current?.scrollPermissions ?? []).filter(row => row.instanceId !== action.instanceId);
    if (permission) permissions.push(permission);
    const value = inventoryValue(current, data.expectedRevision + 1, validateTransferredInventory(inventory));
    if (permissions.length) value.scrollPermissions = permissions; else delete value.scrollPermissions;
    return [{ op: 'add', path: toPointer(root, token.id, 'npcInventory'), value }];
  }
  if (action.kind === 'armor.select') {
    ctx.requireGm(role);
    const validate = (id: string | null, shield: boolean) => {
      if (id === null) return;
      const entry = inventory.items.find(e => e.instanceId === id);
      const item = entry ? ctx.deps.item(entry.itemId) : undefined;
      const definition = entry && item ? npcArmorDefinition(entry, item, key => ctx.deps.item(key)) : undefined;
      if (!entry || !definition || !npcArmorActive(entry, definition) || (definition.category === 'shield') !== shield || ctx.deps.itemProblems(entry).length) throw violation('Armadura ou escudo inválido, não equipado ou sem sintonização');
    };
    if (action.loadout) {
      validate(action.loadout.armorId, false);
      validate(action.loadout.shieldId, true);
    }
    const value = inventoryValue(current, data.expectedRevision + 1, validateTransferredInventory(inventory));
    delete value.armorLoadout;
    if (action.loadout) {
      const { armorId, shieldId, armorTrained, shieldTrained } = action.loadout;
      value.armorLoadout = { armorId, shieldId, ...(armorId !== null && armorTrained !== undefined ? { armorTrained } : {}), ...(shieldId !== null && shieldTrained !== undefined ? { shieldTrained } : {}) };
    }
    return [{ op: 'add', path: toPointer(root, token.id, 'npcInventory'), value }];
  }
  if (action.kind === 'weapon.proficiency') {
    ctx.requireGm(role);
    const entry = inventory.items.find(e => e.instanceId === action.instanceId);
    const item = entry ? ctx.deps.item(entry.itemId) : undefined;
    if (!entry || !item || !npcWeaponDefinition(entry, item, id => ctx.deps.item(id)) || ctx.deps.itemProblems(entry).length) throw violation('Arma não suportada');
    const ids = (current?.weaponProficientIds ?? []).filter(id => id !== action.instanceId);
    if (action.proficient) ids.push(action.instanceId);
    return [{ op: 'add', path: toPointer(root, token.id, 'npcInventory'), value: inventoryValue(current, data.expectedRevision + 1, inventory, current?.defensiveItemIds ?? [], ids) }];
  }
  if (action.kind === 'passive.approve') {
    ctx.requireGm(role);
    const entry = inventory.items.find(e => e.instanceId === action.instanceId);
    const item = entry ? ctx.deps.item(entry.itemId) : undefined;
    if (!entry) throw violation('Item não encontrado na raiz');
    if (action.approved && (!item || ctx.deps.itemProblems(entry).length || !npcAccessoryActive(item, entry) ||
        !npcAccessoryPassiveEffects(item, entry.variantId).length || entry.pact)) throw violation('Acessório passivo não suportado ou inativo');
    const ids = (current?.passiveItemIds ?? []).filter(id => id !== action.instanceId);
    if (action.approved) ids.push(action.instanceId);
    const value = inventoryValue(current, data.expectedRevision + 1, validateTransferredInventory(inventory));
    if (ids.length) value.passiveItemIds = ids;
    else delete value.passiveItemIds;
    return [{ op: 'add', path: toPointer(root, token.id, 'npcInventory'), value }];
  }
  if (action.kind === 'save.approve') {
    ctx.requireGm(role);
    const entry = inventory.items.find(e => e.instanceId === action.instanceId);
    const item = entry ? ctx.deps.item(entry.itemId) : undefined;
    if (!entry) throw violation('Item não encontrado na raiz');
    if (action.approved && (!item || ctx.deps.itemProblems(entry).length || !npcAccessoryActive(item, entry) || !npcAccessorySaveEffects(item, entry.variantId).length || entry.pact)) throw violation('Acessório de salvaguarda não suportado ou inativo');
    const ids = (current?.saveItemIds ?? []).filter(id => id !== action.instanceId);
    if (action.approved) ids.push(action.instanceId);
    const value = inventoryValue(current, data.expectedRevision + 1, validateTransferredInventory(inventory));
    if (ids.length) value.saveItemIds = ids;
    else delete value.saveItemIds;
    return [{ op: 'add', path: toPointer(root, token.id, 'npcInventory'), value }];
  }
  if (action.kind === 'defense.approve') {
    ctx.requireGm(role);
    const entry = inventory.items.find(e => e.instanceId === action.instanceId);
    const item = entry ? ctx.deps.item(entry.itemId) : undefined;
    if (!entry) throw violation('Item não encontrado na raiz');
    if (action.approved && (!item || ctx.deps.itemProblems(entry).length || !npcAccessoryActive(item, entry) || !npcAccessoryDefenses(item, entry.variantId).length)) throw violation('Acessório defensivo não suportado ou inativo');
    const ids = (current?.defensiveItemIds ?? []).filter(id => id !== action.instanceId);
    if (action.approved) ids.push(action.instanceId);
    return [patch(inventory, ids)];
  }
  if (action.kind === 'actor.transfer' || action.kind === 'actor.coins') {
    ctx.requireGm(role);
    const peer = action.peer;
    let other: Inventory;
    let peerPath: string;
    let peerPrevious: Token['npcInventory'] = undefined;
    if (peer.kind === 'character') {
      const character = ctx.ownCharacter(playerId, role, peer.characterId);
      if (character.form) throw violation('Personagem transformado');
      other = structuredClone(character.inventory);
      peerPath = toPointer('characters', character.id, 'inventory');
    } else {
      const target = ctx.token(peer.tokenId);
      if (target.id === token.id || target.characterId !== null || target.monsterId === null || target.summon !== null || target.form || target.shift) throw violation('Destino de NPC inválido');
      if ((target.npcInventory?.revision ?? 0) !== peer.expectedRevision) throw violation('Inventário do outro NPC alterado');
      peerPrevious = target.npcInventory;
      other = structuredClone(target.npcInventory?.inventory ?? empty());
      peerPath = toPointer('tokens', target.id, 'npcInventory');
    }
    const source = action.direction === 'deposit' ? other : inventory;
    const destination = action.direction === 'deposit' ? inventory : other;
    if (action.kind === 'actor.transfer') transferItem(ctx, source, destination, action, entry => {
      const problems = ctx.deps.itemProblems(entry);
      const definition = ctx.deps.item(entry.itemId);
      if (!definition || problems.length || (definition.kind === 'gear' && (definition.service || definition.vehicle))) throw violation('Item inválido para transferência');
    });
    else transferCoins(source, destination, action);
    const validated = validateTransferredInventory(inventory);
    const validatedPeer = validateTransferredInventory(other);
    return [
      patch(validated),
      peer.kind === 'npc' ? { op: 'add', path: peerPath, value: inventoryValue(peerPrevious, peer.expectedRevision + 1, validatedPeer) } : { op: 'replace', path: peerPath, value: validatedPeer },
    ];
  }
  const characterId = token.id; // Identificador exigido pelo tipo do comando compartilhado; não acessa personagem.
  switch (action.kind) {
    case 'add': {
      const { itemId, baseItemId, variantId, spellId, quantity } = action;
      const problems = ctx.deps.itemProblems(action);
      if (problems.length) throw violation(problems[0] ?? 'Item inválido');
      const definition = ctx.deps.item(itemId);
      if (!definition || (definition.kind === 'gear' && (definition.service || definition.vehicle))) throw violation('Item inválido');
      const separate = hasActivityUses(definition, action.variantId);
      if (quantity > 1 && chargedItem(definition) && !separate) throw violation('Cadastre itens com cargas individualmente');
      const entry: InventoryEntry = { instanceId: ctx.deps.newId(), itemId, quantity, equipped: false, attuned: false,
        ...(baseItemId === undefined ? {} : { baseItemId }), ...(variantId === undefined ? {} : { variantId }), ...(spellId === undefined ? {} : { spellId }) };
      inventory.items.push(...Array.from({ length: separate ? quantity : 1 }, (_, index) => separate ? { ...entry, quantity: 1, instanceId: index === 0 ? entry.instanceId : ctx.deps.newId() } : entry));
      break;
    }
    case 'remove':
    case 'update': {
      const index = inventory.items.findIndex(entry => entry.instanceId === action.instanceId);
      const entry = inventory.items[index];
      if (!entry) throw violation('Item não encontrado na raiz');
      if (action.kind === 'remove') { inventory.items.splice(index, 1); break; }
      const definition = ctx.deps.item(entry.itemId);
      if (!definition) throw violation('Item não encontrado no compêndio');
      if (action.quantity > 1 && (chargedItem(definition) || hasActivityUses(definition, entry.variantId))) throw violation('Itens com cargas ou usos independentes devem ser individuais');
      if (action.equipped && !['weapon', 'armor', 'magic_item'].includes(definition.kind) && !itemActivities(definition, entry.variantId).some(activity => activity.activation === 'equipped')) throw violation('Este item não pode ser equipado');
      if (action.attuned && (!(definition.kind === 'magic_item' ? definition.attunement : definition.activation === 'attuned') || action.quantity !== 1)) throw violation('Este item não pode ser sintonizado');
      if (action.attuned && inventory.items.filter(item => item.instanceId !== entry.instanceId && item.attuned).length >= MAX_ATTUNED_ITEMS) throw violation('Limite de sintonização atingido');
      entry.quantity = action.quantity; entry.equipped = action.equipped; entry.attuned = action.attuned;
      // Ao perder sintonização, descartar a seleção em vez de reativar implicitamente depois.
      if (current?.armorLoadout && (current.armorLoadout.armorId === entry.instanceId || current.armorLoadout.shieldId === entry.instanceId)) {
        const armor = npcArmorDefinition(entry, definition, id => ctx.deps.item(id));
        if (!armor || !npcArmorActive(entry, armor)) {
          const value = inventoryValue(current, data.expectedRevision + 1, validateTransferredInventory(inventory));
          if (value.armorLoadout) {
            if (value.armorLoadout.armorId === entry.instanceId) { value.armorLoadout.armorId = null; delete value.armorLoadout.armorTrained; }
            if (value.armorLoadout.shieldId === entry.instanceId) { value.armorLoadout.shieldId = null; delete value.armorLoadout.shieldTrained; }
          }
          return [{ op: 'add', path: toPointer(root, token.id, 'npcInventory'), value }];
        }
      }
      break;
    }
    case 'currency': inventory.currency = { ...action.currency }; break;
    case 'container.open': inventory = mutateInventoryContainers(ctx, inventory, { kind: action.kind, data: { characterId, instanceId: action.instanceId } }); break;
    case 'container.close': inventory = mutateInventoryContainers(ctx, inventory, { kind: action.kind, data: { characterId, containerId: action.containerId } }); break;
    case 'container.move': inventory = mutateInventoryContainers(ctx, inventory, { kind: action.kind, data: { characterId, containerId: action.containerId, destinationId: action.destinationId } }); break;
    case 'container.transfer': inventory = mutateInventoryContainers(ctx, inventory, { kind: action.kind, data: { characterId, instanceId: action.instanceId, sourceId: action.sourceId, destinationId: action.destinationId, quantity: action.quantity, expectedQuantity: action.expectedQuantity } }); break;
    case 'container.coins': inventory = mutateInventoryContainers(ctx, inventory, { kind: action.kind, data: { characterId, sourceId: action.sourceId, destinationId: action.destinationId, coin: action.coin, quantity: action.quantity, expectedQuantity: action.expectedQuantity } }); break;
  }
  return [patch(inventory)];
}
