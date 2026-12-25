import { recordedDiceTerms } from './damage-playback';
import { activityUsesAfterRecovery, availableCharges, chargedItem, lastChargeOutcome, rollDice, usedItemName, type Inventory, type InventoryEntry } from 'rules-engine';
import { type ChatEntry, type PatchOp, type Token, toPointer } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { validateTransferredInventory } from './inventory-transfer';
import type { createEnvironmentRollBudget } from './environment-rolls';

type InventoryRoll = NonNullable<Extract<ChatEntry, { kind: 'monster_action' }>['inventoryRolls']>[number];

/** Muta somente a cópia do inventário, antes do patch atômico do comando. */
export function changeNpcCharges(ctx: SessionContext, inventory: Inventory, entry: InventoryEntry, amount: number, change: 'spend' | 'restore'): { notes: string[]; roll?: InventoryRoll } {
  const charged = chargedItem(ctx.deps.item(entry.itemId));
  if (!charged || entry.quantity !== 1 || entry.pact || ctx.deps.itemProblems(entry).length) throw violation('Item com cargas inválido ou não individual');
  const name = usedItemName(charged.item, entry.variantId).slice(0, 100);
  const available = availableCharges(charged.max, entry);
  if (change === 'restore') {
    if (amount > charged.max - available) throw violation('Não há tantas cargas gastas');
    entry.chargesSpent = charged.max - available - amount;
    return { notes: [`${name}: recuperou ${amount}, restam ${available + amount}/${charged.max}`] };
  }
  if (amount > available) throw violation(name + ': cargas insuficientes');
  if (amount === 0) return { notes: [`${name}: sem gasto de cargas, restam ${available}/${charged.max}`] };
  const left = available - amount;
  entry.chargesSpent = charged.max - left;
  const notes = [`${name}: gastou ${amount}, restam ${left}/${charged.max}`];
  const rule = charged.item.charges?.lastCharge;
  let roll: InventoryRoll | undefined;
  if (left === 0 && rule !== undefined) {
    const result = rule === 'destroyed' ? undefined : rollDice('1d20', ctx.deps.rng);
    if (result) roll = { rolls: result.rolls, total: result.total, ...recordedDiceTerms(result.expression, result.rolls) };
    const d20 = result?.total;
    if (d20 !== undefined) notes.push(`Última carga: d20 = ${d20}`);
    const outcome = lastChargeOutcome(rule, d20 ?? 0);
    if (outcome === 'destroyed') {
      inventory.items = inventory.items.filter(e => e.instanceId !== entry.instanceId);
      notes.push('Item destruído.');
    } else if (outcome === 'gm') notes.push('Consequência da última carga: mestre aplica.');
  }
  return { notes, ...(roll ? { roll } : {}) };
}

/** O amanhecer recupera os itens na raiz uma vez por instância; não revela inventários privados no log público. */
export function npcDawnChargeRecovery(ctx: SessionContext, playerId: string, budget: ReturnType<typeof createEnvironmentRollBudget>): PatchOp[] {
  const ops: PatchOp[] = [];
  for (const token of Object.values(ctx.current.tokens)) {
    const previous = token.npcInventory;
    if (!previous || token.characterId !== null || token.monsterId === null || token.summon !== null) continue;
    const inventory = structuredClone(previous.inventory);
    let changed = false;
    const notes: string[] = [];
    const rolls: (InventoryRoll | undefined)[] = [];
    for (const entry of inventory.items) {
      const charged = chargedItem(ctx.deps.item(entry.itemId));
      if (!charged?.regain || entry.quantity !== 1 || !entry.chargesSpent || entry.pact || ctx.deps.itemProblems(entry).length) continue;
      const result = rollDice(charged.regain, ctx.deps.rng);
      const rolled = Math.max(0, result.total);
      const before = availableCharges(charged.max, entry);
      const available = Math.min(charged.max, before + rolled);
      const spent = charged.max - available;
      if (spent === entry.chargesSpent) continue;
      entry.chargesSpent = spent;
      changed = true;
      notes.push(`${usedItemName(charged.item, entry.variantId).slice(0, 100)}: recuperou ${available - before} (${charged.regain}: ${rolled}), restam ${available}/${charged.max}`);
      const roll = budget.roll(result);
      rolls.push(roll ? { ...roll, ...recordedDiceTerms(result.expression, result.rolls) } : undefined);
    }
    const activityNotes = recoverNpcActivities(ctx, inventory, 'dawn');
    if (activityNotes.length) changed = true;
    // Preserve each charge roll's index before appending activity notes.
    notes.push(...activityNotes);
    if (changed) {
      ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'npcInventory'), value: { ...previous, revision: previous.revision + 1, inventory: validateTransferredInventory(inventory) } });
      for (let offset = 0; offset < notes.length; offset += 50) {
        const inventoryRolls = rolls.slice(offset, offset + 50).filter(roll => roll !== undefined);
        ops.push(ctx.appendChat({ kind: 'monster_action', ...ctx.entryBase(playerId), tokenId: token.id,
          monsterName: token.name, actionName: activityNotes.length ? 'Cargas e usos ao amanhecer' : 'Cargas ao amanhecer', privateInventory: true,
          notes: notes.slice(offset, offset + 50), ...(inventoryRolls.length ? { inventoryRolls } : {}) }));
      }
    }
  }
  return ops;
}

/** O mesmo cálculo de recuperação das cópias de personagens, sem saldo fictício. */
function recoverNpcActivities(ctx: SessionContext, inventory: Inventory, kind: 'short' | 'long' | 'dawn'): string[] {
  const notes: string[] = [];
  const recover = (entry: InventoryEntry): InventoryEntry => {
    const item = ctx.deps.item(entry.itemId);
    if (!item || !entry.activityUsesSpent || ctx.deps.itemProblems(entry).length) return entry;
    const result = activityUsesAfterRecovery(item, entry, kind);
    notes.push(...result.recovered.map(row => (item.name + ': ' + row.name + ' +' + String(row.amount) + ' (' + String(row.available) + '/' + String(row.max) + ')').slice(0, 200)));
    return result.entry;
  };
  inventory.items = inventory.items.map(recover);
  if (inventory.containers) inventory.containers = inventory.containers.map(container => ({ ...container, shell: recover(container.shell), items: container.items.map(recover) }));
  return notes;
}

export function npcRestActivityRecovery(ctx: SessionContext, playerId: string, token: Token, kind: 'short' | 'long'): PatchOp[] {
  const previous = token.npcInventory;
  if (!previous || token.characterId !== null || token.monsterId === null || token.summon !== null) return [];
  const inventory = structuredClone(previous.inventory);
  const notes = recoverNpcActivities(ctx, inventory, kind);
  if (!notes.length) return [];
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('tokens', token.id, 'npcInventory'), value: { ...previous, revision: previous.revision + 1, inventory: validateTransferredInventory(inventory) } }];
  for (let offset = 0; offset < notes.length; offset += 50) ops.push(ctx.appendChat({ kind: 'monster_action', ...ctx.entryBase(playerId), tokenId: token.id, monsterName: token.name, actionName: 'Usos recuperados no descanso', privateInventory: true, notes: notes.slice(offset, offset + 50) }));
  return ops;
}
