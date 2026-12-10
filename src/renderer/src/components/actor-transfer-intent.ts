import type { Inventory } from 'rules-engine';
import type { Intent, IntentData, SessionCharacter, Token } from '../../../shared/protocol';

type Action = IntentData<'npc.inventory'>['action'];
type Peer = Extract<Action, { kind: 'actor.transfer' }>['peer'];
export type TransferIntent = Extract<Intent, { kind: 'npc.inventory' }>;
export type TransferEndpoint = { key: string; name: string; inventory: Inventory; peer: Peer };
export type TransferRequest =
  | { kind: 'actor.transfer'; instanceId: string; quantity: number; expectedQuantity: number }
  | { kind: 'actor.coins'; coin: keyof Inventory['currency']; quantity: number; expectedQuantity: number };

export const emptyInventory = (): Inventory => ({ items: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 } });

export function npcTransferEligible(token: Token): boolean {
  return token.characterId === null && token.monsterId !== null && token.summon === null && !token.form && !token.shift;
}

export function npcTransferEndpoint(token: Token): TransferEndpoint {
  return { key: 'npc:' + token.id, name: token.name + ' (NPC · ' + token.id.slice(0, 8) + ')',
    inventory: token.npcInventory?.inventory ?? emptyInventory(),
    peer: { kind: 'npc', tokenId: token.id, expectedRevision: token.npcInventory?.revision ?? 0 } };
}

export function characterTransferEndpoint(character: SessionCharacter): TransferEndpoint {
  return { key: 'character:' + character.id, name: character.name + ' (personagem)',
    inventory: character.inventory, peer: { kind: 'character', characterId: character.id } };
}

/** The NPC protocol is relative to an NPC anchor, not the sheet the GM opened.
 * Always use the current NPC revision and the exact source stack/balance.
 * Ownership, permissions, capacity and atomic writes remain host decisions.
 */
export function actorTransferIntent(source: TransferEndpoint, destination: TransferEndpoint, request: TransferRequest, preferredAnchorKey?: string): TransferIntent | undefined {
  if (source.key === destination.key || !Number.isSafeInteger(request.quantity) || request.quantity <= 0 || request.quantity > request.expectedQuantity) return undefined;
  if (request.kind === 'actor.transfer') {
    const item = source.inventory.items.find(entry => entry.instanceId === request.instanceId);
    if (!item || item.equipped || item.attuned || item.pact || item.quantity !== request.expectedQuantity) return undefined;
  } else if (source.inventory.currency[request.coin] !== request.expectedQuantity) return undefined;
  // On an NPC sheet keep the open NPC as the anchor in both directions.
  // The NPC panel shares its own pending/revision guard with other actions.
  const outgoing = source.peer.kind === 'npc' && !(destination.peer.kind === 'npc' && destination.key === preferredAnchorKey);
  const anchor = outgoing ? source.peer : destination.peer;
  if (anchor.kind !== 'npc') return undefined;
  const peer = outgoing ? destination.peer : source.peer;
  const action: Action = { ...request, peer, direction: outgoing ? 'withdraw' : 'deposit' };
  return { kind: 'npc.inventory', data: { tokenId: anchor.tokenId, expectedRevision: anchor.expectedRevision, action } };
}
