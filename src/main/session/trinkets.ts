import { recordedDiceTerms } from './damage-playback';
import { trinketItemId } from 'rules-engine';
import { MAX_INVENTORY_ITEMS, type PatchOp, type Role, toPointer } from '../../shared/protocol';
import { type InventoryEntry, notAllowed, type SessionContext, violation } from './context';

/**
 * Bugigangas (SRD 5.2.1, "Trinkets"; nota 0131): o Host rola 1d100 na tabela
 * e põe o item no inventário. O dono rola uma vez (se não tem bugiganga); o
 * mestre, sempre. Função do executor da sessão.
 */
export function rollTrinket(ctx: SessionContext, playerId: string, role: Role, characterId: string): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, characterId);
  const isTrinket = (itemId: string): boolean => {
    const item = ctx.deps.item(itemId);
    return item?.kind === 'gear' && item.trinket !== undefined;
  };
  if (role !== 'gm' && character.inventory.items.some((e) => isTrinket(e.itemId))) throw notAllowed(`${character.name} já tem uma bugiganga; peça ao mestre para rolar outra`);
  if (character.inventory.items.length >= MAX_INVENTORY_ITEMS) throw violation(`No máximo ${MAX_INVENTORY_ITEMS} itens no inventário`);
  const roll = ctx.deps.rng.roll(100);
  const item = ctx.deps.item(trinketItemId(roll));
  if (!item) throw violation('Bugiganga não encontrada no compêndio');
  const entry: InventoryEntry = { instanceId: ctx.deps.newId(), itemId: item.id, quantity: 1, equipped: false, attuned: false };
  return [
    { op: 'add', path: toPointer('characters', character.id, 'inventory', 'items', '-'), value: entry },
    ctx.appendChat({ kind: 'trinket_rolled', ...ctx.entryBase(playerId), characterName: character.name, roll, ...recordedDiceTerms('1d100', [{ sides: 100, value: roll }]), itemName: item.name.replace(/^Trinket: /, '').slice(0, 200) }),
  ];
}
