import { activityUsesAvailable, itemActivities, activityUsesAfterRecovery, type InventoryEntry } from 'rules-engine';
import { type IntentData, type Role, type PatchOp, type SessionCharacter, toPointer } from '../../shared/protocol';
import { violation, type SessionContext } from './context';
import { inventoryEntry } from './characters';

/** Recuperação da cópia real, inclusive dentro de recipientes do personagem. */
export function recoverActivityUses(ctx: SessionContext, character: SessionCharacter, event: 'short' | 'long' | 'dawn'): { ops: PatchOp[]; notes: string[] } {
  const ops: PatchOp[] = [];
  const notes: string[] = [];
  const recover = (entry: InventoryEntry, ...path: string[]) => {
    const item = ctx.deps.item(entry.itemId);
    if (!item || !entry.activityUsesSpent) return;
    const result = activityUsesAfterRecovery(item, entry, event);
    if (result.entry === entry) return;
    ops.push({ op: 'replace', path: toPointer('characters', character.id, 'inventory', ...path, 'activityUsesSpent'), value: result.entry.activityUsesSpent });
    notes.push(...result.recovered.map(row => (item.name + ': ' + row.name + ' +' + String(row.amount) + ' (' + String(row.available) + '/' + String(row.max) + ')').slice(0, 400)));
  };
  character.inventory.items.forEach((entry, index) => { recover(entry, 'items', String(index)); });
  character.inventory.containers?.forEach((container, index) => {
    recover(container.shell, 'containers', String(index), 'shell');
    container.items.forEach((entry, itemIndex) => { recover(entry, 'containers', String(index), 'items', String(itemIndex)); });
  });
  return { ops, notes };
}

/** Ajustes de usos: somente o mestre, com comparação do saldo observado. */
export function setActivityUses(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'item.activityUses'>): PatchOp[] {
  ctx.requireGm(role);
  const character = ctx.ownCharacter(playerId, role, data.characterId);
  const { entry, index } = inventoryEntry(ctx, character, data.instanceId);
  const item = ctx.deps.item(entry.itemId);
  const activity = item && itemActivities(item, entry.variantId).find(row => row.id === data.activityId);
  if (!activity?.uses || entry.quantity !== 1) throw violation('Esta cópia não tem a reserva da atividade');
  if (data.available > activity.uses.max || activityUsesAvailable(activity, entry) !== data.expectedAvailable) throw violation('Saldo alterado ou inválido');
  const spent = Object.fromEntries(Object.entries(entry.activityUsesSpent ?? {}).filter(([id]) => id !== activity.id));
  if (data.available < activity.uses.max) spent[activity.id] = activity.uses.max - data.available;
  return [{ op: entry.activityUsesSpent === undefined ? 'add' : 'replace', path: toPointer('characters', character.id, 'inventory', 'items', String(index), 'activityUsesSpent'), value: spent }];
}
