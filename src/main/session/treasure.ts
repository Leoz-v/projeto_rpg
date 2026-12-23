import { chargedItem, generateTreasure, itemRefName } from 'rules-engine';
import { COINS } from '../../shared/encounter-coins';
import { type Intent, MAX_COINS, MAX_INVENTORY_ITEMS, type PatchOp, type Role, toPointer, type TreasureRequest } from '../../shared/protocol';
import { type SessionContext, violation } from './context';
import { partyLevels } from './encounter-generator';
import { freshItem, transferCharacter } from './encounters';
import { validateTransferredInventory } from './inventory-transfer';

/** Sorteia um tesouro conforme o nível do grupo (nota 0328). O resultado é uma entrada do chat só do mestre. */
export function generateTreasureEntry(ctx: SessionContext, playerId: string, role: Role, request: TreasureRequest): PatchOp[] {
  ctx.requireGm(role);
  const compendium = ctx.deps.compendium?.(ctx.current);
  if (!compendium) throw violation('Compêndio indisponível');
  const { coins, items } = generateTreasure(partyLevels(ctx, request.party), request.size, compendium, ctx.deps.rng);
  return [ctx.appendChat({
    kind: 'treasure_generated', ...ctx.entryBase(playerId), request, coins,
    items: items.map((item) => ({ ...item, name: itemRefName(item, (id) => ctx.deps.item(id), (id) => ctx.deps.spell(id)?.name).slice(0, 300) })),
  })];
}

/** O tesouro que o mestre revisou vai para o saque de um encontro ou para um personagem, tudo ou nada. */
export function giveTreasure(ctx: SessionContext, role: Role, { target, coins, items }: Extract<Intent, { kind: 'treasure.give' }>['data']): PatchOp[] {
  ctx.requireGm(role);
  // Cada item com cargas é uma cópia: gastar uma não gasta as outras. Cópias demais o inventário recusa.
  const entries = items.flatMap((item) => (chargedItem(ctx.deps.item(item.itemId)) && item.quantity > 1
    ? Array.from({ length: Math.min(item.quantity, MAX_INVENTORY_ITEMS + 1) }, () => freshItem(ctx, { ...item, quantity: 1 })) : [freshItem(ctx, item)]));
  const fill = (inventory: Parameters<typeof validateTransferredInventory>[0]) => {
    const currency = { ...inventory.currency };
    for (const coin of COINS) {
      currency[coin] += coins[coin];
      if (currency[coin] > MAX_COINS) throw violation('Moedas demais para um inventário');
    }
    return validateTransferredInventory({ ...structuredClone(inventory), currency, items: [...structuredClone(inventory.items), ...entries] });
  };
  if ('characterId' in target) {
    const character = transferCharacter(ctx, target.characterId);
    return [{ op: 'replace', path: toPointer('characters', character.id, 'inventory'), value: fill(character.inventory) }];
  }
  const encounter = ctx.current.encounters?.[target.encounterId];
  if (!encounter || encounter.revision !== target.expectedRevision) throw violation('Encontro alterado ou removido');
  return [{ op: 'replace', path: toPointer('encounters', encounter.id), value: { ...encounter, inventory: fill(encounter.inventory), revision: encounter.revision + 1 } }];
}
