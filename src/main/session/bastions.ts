import { payCoins, InventorySchema, bastionSpecialSlots } from 'rules-engine';
import { MAX_BASTION_FACILITIES, MAX_BASTION_TEMPLATES, MAX_COINS, MAX_INVENTORY_ITEMS, MAX_ITEM_QUANTITY, toPointer, type Intent, type PatchOp, type RegisteredBastion, type BastionTemplate, type Role } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

type BastionIntent = Extract<Intent, { kind: 'bastion.template.create' | 'bastion.template.update' | 'bastion.template.remove' | 'bastion.build.template' | 'bastion.create' | 'bastion.update' | 'bastion.remove' | 'bastion.build' | 'bastion.facility.update' | 'bastion.facility.remove' | 'bastion.order' | 'bastion.turn' }>;

function validateTemplate(ctx: SessionContext, definition: Omit<BastionTemplate, 'id' | 'revision'>) {
  const reward = definition.reward;
  if (reward.kind !== 'item') return;
  const item = ctx.deps.item(reward.itemId);
  if (!item || item.kind === 'magic_item' || (item.kind === 'gear' && (item.service || item.vehicle || item.contents.length > 0)) ||
      ctx.deps.itemProblems({ itemId: reward.itemId }).length > 0) throw violation('Recompensa deve ser um item mundano simples válido do compêndio');
}

/** Persistência e relógio de campanha. Efeitos específicos de instalações são arbitrados pelo mestre. */
export function mutateBastion(ctx: SessionContext, playerId: string, role: Role, intent: BastionIntent): PatchOp[] {
  if (intent.kind !== 'bastion.order') ctx.requireGm(role);
  const bastions = ctx.current.bastions ?? {};
  const catalog = ctx.current.bastionCatalog ?? {};
  if (intent.kind === 'bastion.template.create') {
    if (Object.keys(catalog).length >= MAX_BASTION_TEMPLATES) throw violation('Limite de modelos atingido');
    validateTemplate(ctx, intent.data);
    const template = { ...intent.data, id: ctx.deps.newId(), revision: 1 };
    return [{ op: 'add', path: '/bastionCatalog', value: { ...catalog, [template.id]: template } }];
  }
  if (intent.kind === 'bastion.template.update' || intent.kind === 'bastion.template.remove') {
    const old = catalog[intent.data.templateId];
    if (!old || old.revision !== intent.data.expectedRevision) throw violation('Modelo alterado ou removido');
    const path = toPointer('bastionCatalog', old.id);
    if (intent.kind === 'bastion.template.remove') return [{ op: 'remove', path }];
    validateTemplate(ctx, intent.data.definition);
    return [{ op: 'replace', path, value: { ...intent.data.definition, id: old.id, revision: old.revision + 1 } }];
  }
  if (intent.kind === 'bastion.create') {
    const { characterId, name } = intent.data;
    ctx.ownCharacter(playerId, role, characterId);
    if (Object.values(bastions).some((entry) => entry.characterId === characterId)) throw violation('Personagem já possui um bastião');
    if (Object.keys(bastions).length >= 30) throw violation('Limite de bastiões atingido');
    const bastion: RegisteredBastion = { id: ctx.deps.newId(), characterId, name, description: '', revision: 1, turn: 0, days: 0, facilities: [], history: [] };
    return [{ op: 'add', path: '/bastions', value: { ...bastions, [bastion.id]: bastion } }];
  }
  const current = bastions[intent.data.bastionId];
  if (!current) throw violation('Bastião não encontrado');
  const owner = ctx.ownCharacter(playerId, role, current.characterId);
  if (current.revision !== intent.data.expectedRevision) throw violation('Bastião alterado; revise a versão atual');
  const path = toPointer('bastions', current.id);
  const replace = (changes: Partial<RegisteredBastion>): PatchOp => ({
    op: 'replace', path, value: { ...current, ...changes, revision: current.revision + 1 },
  });
  if (intent.kind === 'bastion.update') return [replace({ name: intent.data.name, description: intent.data.description })];
  if (intent.kind === 'bastion.remove') {
    if (current.facilities.length) throw violation('Remova as instalações antes de excluir o bastião');
    return [{ op: 'remove', path }];
  }
  if (intent.kind === 'bastion.build.template') {
    if (ctx.current.combat) throw violation('Construção fora de combate');
    const rule = catalog[intent.data.templateId];
    if (!rule || rule.revision !== intent.data.templateRevision) throw violation('Modelo alterado ou removido');
    validateTemplate(ctx, rule);
    if (current.facilities.length >= MAX_BASTION_FACILITIES) throw violation('Limite de instalações atingido');
    const level = ctx.deps.characterSheet(owner)?.level ?? 0;
    if (level < rule.minimumLevel) throw violation('Nível insuficiente para a instalação');
    if (rule.kind === 'special' && current.facilities.filter((entry) => entry.kind === 'special').length >= bastionSpecialSlots(level)) throw violation('Limite de instalações especiais por nível atingido');
    const after = rule.costGp === 0 ? owner.inventory.currency : payCoins(owner.inventory.currency, rule.costGp * 100);
    if (after === null || Object.values(after).some((n) => n > MAX_COINS)) throw violation('Saldo insuficiente ou troco acima do limite');
    return [
      replace({ facilities: [...current.facilities, {
        id: ctx.deps.newId(), name: rule.name, kind: rule.kind, size: rule.size, hirelings: rule.days === 0 ? rule.hirelings : 0,
        defenders: 0, disabled: false, notes: '', costGp: rule.costGp, daysRemaining: rule.days, order: null, template: structuredClone(rule),
      }] }),
      ...(rule.costGp === 0 ? [] : [{ op: 'replace' as const, path: toPointer('characters', owner.id, 'inventory', 'currency'), value: after }]),
    ];
  }
  if (intent.kind === 'bastion.build') {
    if (ctx.current.combat) throw violation('Construção fora de combate');
    if (current.facilities.length >= MAX_BASTION_FACILITIES) throw violation('Limite de instalações atingido');
    const { name, kind, size, hirelings, defenders, disabled, notes, costGp, days } = intent.data;
    if (days > 0 && (hirelings > 0 || defenders > 0)) throw violation('Instalação em construção não pode ter pessoal ativo');
    const after = payCoins(owner.inventory.currency, costGp * 100);
    if (after === null || Object.values(after).some((n) => n > MAX_COINS)) throw violation('Saldo insuficiente ou troco acima do limite');
    return [
      replace({ facilities: [...current.facilities, { id: ctx.deps.newId(), name, kind, size, hirelings, defenders, disabled, notes, costGp, daysRemaining: days, order: null }] }),
      ...(costGp === 0 ? [] : [{ op: 'replace' as const, path: toPointer('characters', owner.id, 'inventory', 'currency'), value: after }]),
    ];
  }
  if (intent.kind === 'bastion.turn') {
    if (ctx.current.combat) throw violation('Resolva o turno do bastião fora de combate');
    if (current.turn >= 1000000) throw violation('Limite de turnos atingido');
    const active = current.facilities.filter((facility) => facility.order !== null && !facility.disabled && facility.daysRemaining === 0);
    const outcomes = new Map(intent.data.results.map((entry) => [entry.facilityId, entry.outcome]));
    const manual = active.filter((facility) => !facility.template || facility.template.reward.kind === 'manual');
    if (outcomes.size !== manual.length || manual.some((facility) => !outcomes.has(facility.id))) throw violation('Informe exatamente um resultado por ordem manual');
    const inventory = structuredClone(owner.inventory);
    // Todos os custos são pagos antes dos benefícios: a ordem de cadastro não
    // determina se uma recompensa de uma instalação financia a ordem de outra.
    const totalCost = active.reduce((sum, facility) => sum + (facility.template?.orderCostGp ?? 0), 0);
    let inventoryChanged = totalCost > 0;
    if (totalCost > 0) {
      const after = payCoins(inventory.currency, totalCost * 100);
      if (!after || Object.values(after).some((n) => n > MAX_COINS)) throw violation('Saldo insuficiente para executar as ordens');
      inventory.currency = after;
    }
    const defenders = new Map<string, number>();
    const results: RegisteredBastion['history'][number]['results'] = [];
    for (const facility of active) {
      const order = facility.order;
      if (order === null) continue;
      const rule = facility.template;
      if (facility.hirelings === 0 || (rule && (facility.hirelings < rule.hirelings || rule.order !== order))) throw violation('Instalação sem pessoal ou ordem incompatível');
      let outcome = outcomes.get(facility.id) ?? '';
      const reward = rule?.reward;
      if (reward?.kind === 'gold') {
        if (inventory.currency.gp + reward.gp > MAX_COINS) throw violation('Recompensa excede o limite da bolsa');
        inventory.currency.gp += reward.gp;
        inventoryChanged = true;
        outcome = `Recebeu ${reward.gp} PO.`;
      } else if (reward?.kind === 'defenders') {
        if (facility.defenders + reward.count > 100) throw violation('Recompensa excede o limite de defensores');
        defenders.set(facility.id, facility.defenders + reward.count);
        outcome = `Recrutou ${reward.count} defensor(es).`;
      } else if (reward?.kind === 'item') {
        if (!rule) throw violation('Modelo ausente');
        validateTemplate(ctx, rule);
        const count = inventory.items.length + (inventory.containers ?? []).reduce((sum, c) => sum + 1 + c.items.length, 0);
        if (count >= MAX_INVENTORY_ITEMS || reward.quantity > MAX_ITEM_QUANTITY) throw violation('Recompensa excede o limite do inventário');
        inventory.items.push({ instanceId: ctx.deps.newId(), itemId: reward.itemId, quantity: reward.quantity, equipped: false, attuned: false });
        inventoryChanged = true;
        outcome = `Recebeu ${reward.quantity} × ${ctx.deps.item(reward.itemId)?.name ?? reward.itemId}.`.slice(0, 450);
      }
      if (rule && rule.orderCostGp > 0) outcome = `${outcome.slice(0, 450)} Custo: ${rule.orderCostGp} PO.`;
      results.push({ facilityId: facility.id, facilityName: facility.name, order, outcome });
    }
    if (inventoryChanged && !InventorySchema.safeParse(inventory).success) throw violation('Inventário resultante inválido');
    const completed = current.facilities.filter((facility) => facility.daysRemaining > 0 && facility.daysRemaining <= 7).map((facility) => facility.name);
    const turn = current.turn + 1;
    return [replace({
      turn, days: current.days + 7,
      facilities: current.facilities.map((facility) => ({
        ...facility, daysRemaining: Math.max(0, facility.daysRemaining - 7), order: null,
        defenders: defenders.get(facility.id) ?? facility.defenders,
        hirelings: facility.template && facility.daysRemaining > 0 && facility.daysRemaining <= 7 ? facility.template.hirelings : facility.hirelings,
      })),
      history: [...current.history, { turn, at: ctx.deps.now(), notes: intent.data.notes, results, completed }].slice(-12),
    }), ...(inventoryChanged ? [{ op: 'replace' as const, path: toPointer('characters', owner.id, 'inventory'), value: inventory }] : [])];
  }
  const id = intent.data.facilityId;
  const facility = current.facilities.find((entry) => entry.id === id);
  if (!facility) throw violation('Instalação não encontrada');
  if (intent.kind === 'bastion.facility.remove') {
    if (facility.order !== null) throw violation('Cancele a ordem antes de remover a instalação');
    return [replace({ facilities: current.facilities.filter((entry) => entry.id !== id) })];
  }
  if (intent.kind === 'bastion.facility.update') {
    const { name, hirelings, defenders, disabled, notes } = intent.data;
    // Tamanho e tipo de construção não são editáveis gratuitamente.
    if (intent.data.kind !== facility.kind || intent.data.size !== facility.size) throw violation('Tipo e tamanho são definidos na construção');
    if (facility.daysRemaining > 0 && (hirelings > 0 || defenders > 0)) throw violation('Instalação em construção não pode ter pessoal ativo');
    if (facility.order !== null && (disabled || hirelings < Math.max(1, facility.template?.hirelings ?? 1))) throw violation('Cancele a ordem antes de desativar ou reduzir o pessoal da instalação');
    return [replace({ facilities: current.facilities.map((entry) => entry.id === id ? { ...entry, name, hirelings, defenders, disabled, notes } : entry) })];
  }
  const order = intent.data.order;
  if (order !== null && (facility.disabled || facility.daysRemaining > 0 || facility.kind !== 'special' || facility.hirelings === 0)) throw violation('Ordem exige instalação especial operacional com ajudantes');
  if (order !== null && facility.template && (facility.template.order !== order || facility.hirelings < facility.template.hirelings)) throw violation('Ordem ou pessoal incompatível com o modelo');
  return [replace({ facilities: current.facilities.map((entry) => entry.id === id ? { ...entry, order } : entry) })];
}
