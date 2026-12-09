import { availableCharges, chargedItem, lastChargeOutcome, rollDice, usedItemName, type Inventory, type InventoryEntry } from 'rules-engine';
import { type PatchOp, toPointer } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { validateTransferredInventory } from './inventory-transfer';

/** Muta somente a cópia do inventário, antes do patch atômico do comando. */
export function changeNpcCharges(ctx: SessionContext, inventory: Inventory, entry: InventoryEntry, amount: number, change: 'spend' | 'restore'): string[] {
  const charged = chargedItem(ctx.deps.item(entry.itemId));
  if (!charged || entry.quantity !== 1 || entry.pact || ctx.deps.itemProblems(entry).length) throw violation('Item com cargas inválido ou não individual');
  const name = usedItemName(charged.item, entry.variantId).slice(0, 100);
  const available = availableCharges(charged.max, entry);
  if (change === 'restore') {
    if (amount > charged.max - available) throw violation('Não há tantas cargas gastas');
    entry.chargesSpent = charged.max - available - amount;
    return [name + ': recuperou ' + amount + ', restam ' + (available + amount) + '/' + charged.max];
  }
  if (amount > available) throw violation(name + ': cargas insuficientes');
  if (amount === 0) return [name + ': sem gasto de cargas, restam ' + available + '/' + charged.max];
  const left = available - amount;
  entry.chargesSpent = charged.max - left;
  const notes = [name + ': gastou ' + amount + ', restam ' + left + '/' + charged.max];
  const rule = charged.item.charges?.lastCharge;
  if (left === 0 && rule !== undefined) {
    const d20 = rule === 'destroyed' ? undefined : rollDice('1d20', ctx.deps.rng).total;
    if (d20 !== undefined) notes.push('Última carga: d20 = ' + d20);
    const outcome = lastChargeOutcome(rule, d20 ?? 0);
    if (outcome === 'destroyed') {
      inventory.items = inventory.items.filter(e => e.instanceId !== entry.instanceId);
      notes.push('Item destruído.');
    } else if (outcome === 'gm') notes.push('Consequência da última carga: mestre aplica.');
  }
  return notes;
}

/** O amanhecer recupera os itens na raiz uma vez por instância; não revela inventários privados no log público. */
export function npcDawnChargeRecovery(ctx: SessionContext, playerId: string): PatchOp[] {
  const ops: PatchOp[] = [];
  for (const token of Object.values(ctx.current.tokens)) {
    const previous = token.npcInventory;
    if (!previous || token.characterId !== null || token.monsterId === null || token.summon !== null) continue;
    const inventory = structuredClone(previous.inventory);
    let changed = false;
    const notes: string[] = [];
    for (const entry of inventory.items) {
      const charged = chargedItem(ctx.deps.item(entry.itemId));
      if (!charged?.regain || entry.quantity !== 1 || !entry.chargesSpent || entry.pact || ctx.deps.itemProblems(entry).length) continue;
      const rolled = Math.max(0, rollDice(charged.regain, ctx.deps.rng).total);
      const before = availableCharges(charged.max, entry);
      const available = Math.min(charged.max, before + rolled);
      const spent = charged.max - available;
      if (spent === entry.chargesSpent) continue;
      entry.chargesSpent = spent;
      changed = true;
      notes.push(usedItemName(charged.item, entry.variantId).slice(0, 100) + ': recuperou ' + (available - before) + ' (' + charged.regain + ': ' + rolled + '), restam ' + available + '/' + charged.max);
    }
    if (changed) {
      ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'npcInventory'), value: { ...previous, revision: previous.revision + 1, inventory: validateTransferredInventory(inventory) } });
      for (let offset = 0; offset < notes.length; offset += 50) ops.push(ctx.appendChat({ kind: 'monster_action', ...ctx.entryBase(playerId), tokenId: token.id, monsterName: token.name, actionName: 'Cargas ao amanhecer', privateInventory: true, notes: notes.slice(offset, offset + 50) }));
    }
  }
  return ops;
}
