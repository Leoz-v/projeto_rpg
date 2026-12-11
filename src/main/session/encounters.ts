import { chargedItem, type InventoryEntry } from 'rules-engine';
import { MAX_SAVED_ENCOUNTERS, toPointer, type Intent, type PatchOp, type Role, type SavedEncounter } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { startCombat } from './combat';
import { transferItem, transferCoins, validateTransferredInventory } from './inventory-transfer';

type EncounterIntent = Extract<Intent, { kind: 'encounter.create' | 'encounter.update' | 'encounter.remove' | 'encounter.start' | 'encounter.loot.add' | 'encounter.loot.remove' | 'encounter.loot.currency' | 'encounter.transfer' | 'encounter.coins' }>;
export function mutateEncounter(ctx: SessionContext, playerId: string, role: Role, intent: EncounterIntent): PatchOp[] {
  ctx.requireGm(role);
  const encounters = ctx.current.encounters ?? {};
  const checkRoster = (mapId: string, ids: readonly string[]) => {
    ctx.map(mapId);
    if (ids.some((id) => ctx.current.tokens[id]?.mapId !== mapId)) throw violation('Selecione tokens existentes do mapa do encontro');
  };
  if (intent.kind === 'encounter.create') {
    if (Object.keys(encounters).length >= MAX_SAVED_ENCOUNTERS) throw violation('Limite de encontros atingido');
    checkRoster(intent.data.mapId, intent.data.tokenIds);
    const encounter: SavedEncounter = { ...intent.data, id: ctx.deps.newId(), revision: 1, inventory: { items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } } };
    return [{ op: 'add', path: '/encounters', value: { ...encounters, [encounter.id]: encounter } }];
  }
  const current = encounters[intent.data.encounterId];
  if (!current || current.revision !== intent.data.expectedRevision) throw violation('Encontro alterado ou removido');
  const path = toPointer('encounters', current.id);
  const replace = (changes: Partial<SavedEncounter>): PatchOp => ({ op: 'replace', path, value: { ...current, ...changes, revision: current.revision + 1 } });
  if (intent.kind === 'encounter.update') {
    const { name, description, mapId, tokenIds } = intent.data;
    checkRoster(mapId, tokenIds);
    return [replace({ name, description, mapId, tokenIds })];
  }
  if (intent.kind === 'encounter.remove') {
    if (current.inventory.items.length || Object.values(current.inventory.currency).some((n) => n > 0)) throw violation('Distribua ou remova o saque antes de excluir o encontro');
    return [{ op: 'remove', path }];
  }
  if (intent.kind === 'encounter.start') {
    if (ctx.current.activeMapId !== current.mapId) throw violation('Ative o mapa do encontro');
    checkRoster(current.mapId, current.tokenIds);
    const tokenIds = current.tokenIds.filter((id) => !ctx.current.tokens[id]?.dead);
    if (!tokenIds.length) throw violation('Encontro sem combatentes vivos');
    return startCombat(ctx, playerId, { tokenIds });
  }
  const inventory = structuredClone(current.inventory);
  if (intent.kind === 'encounter.loot.add') {
    const { itemId, baseItemId, variantId, spellId, quantity } = intent.data;
    const problems = ctx.deps.itemProblems(intent.data);
    if (problems.length) throw violation(problems[0] ?? 'Item inválido');
    const definition = ctx.deps.item(itemId);
    if (!definition || (definition.kind === 'gear' && (definition.service || definition.vehicle))) throw violation('Item de saque inválido');
    if (quantity > 1 && chargedItem(definition)) throw violation('Cadastre itens com cargas individualmente');
    const entry: InventoryEntry = { instanceId: ctx.deps.newId(), itemId, quantity, equipped: false, attuned: false,
      ...(baseItemId === undefined ? {} : { baseItemId }), ...(variantId === undefined ? {} : { variantId }), ...(spellId === undefined ? {} : { spellId }) };
    inventory.items.push(entry);
  } else if (intent.kind === 'encounter.loot.remove') {
    const index = inventory.items.findIndex((entry) => entry.instanceId === intent.data.instanceId);
    if (index < 0) throw violation('Item não encontrado');
    inventory.items.splice(index, 1);
  } else if (intent.kind === 'encounter.loot.currency') {
    inventory.currency = { ...intent.data.currency };
  } else {
    const character = ctx.current.characters[intent.data.characterId];
    if (!character) throw violation('Personagem não encontrado');
    if (ctx.current.combat || character.form) throw violation('Distribua o saque fora de combate e transformação');
    const personal = structuredClone(character.inventory);
    const source = intent.data.direction === 'deposit' ? personal : inventory;
    const target = intent.data.direction === 'deposit' ? inventory : personal;
    if (intent.kind === 'encounter.transfer') transferItem(ctx, source, target, intent.data);
    else transferCoins(source, target, intent.data);
    return [replace({ inventory: validateTransferredInventory(inventory) }), { op: 'replace', path: toPointer('characters', character.id, 'inventory'), value: validateTransferredInventory(personal) }];
  }
  return [replace({ inventory: validateTransferredInventory(inventory) })];
}
