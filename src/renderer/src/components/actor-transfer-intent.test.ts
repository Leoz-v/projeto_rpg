import { describe, expect, it } from 'vitest';
import type { TransferEndpoint, TransferRequest } from './actor-transfer-intent';
import { actorTransferIntent } from './actor-transfer-intent';

const stock = { items: [{ instanceId: 'rope', itemId: 'rope', quantity: 3, equipped: false, attuned: false }], currency: { cp: 0, sp: 0, ep: 0, gp: 9, pp: 0 } };
const pc: TransferEndpoint = { key: 'character:pc', name: 'PC', inventory: stock, peer: { kind: 'character', characterId: 'pc' } };
const npc: TransferEndpoint = { key: 'npc:npc', name: 'NPC', inventory: stock, peer: { kind: 'npc', tokenId: 'npc', expectedRevision: 4 } };
const second: TransferEndpoint = { ...npc, key: 'npc:other', peer: { kind: 'npc', tokenId: 'other', expectedRevision: 7 } };
const item: TransferRequest = { kind: 'actor.transfer', instanceId: 'rope', quantity: 2, expectedQuantity: 3 };
const coins: TransferRequest = { kind: 'actor.coins', coin: 'gp', quantity: 5, expectedQuantity: 9 };

describe('actor transfer intent routing', () => {
  it('deposits from a character into the NPC anchor using its revision', () => {
    expect(actorTransferIntent(pc, npc, item)).toEqual({ kind: 'npc.inventory', data: {
      tokenId: 'npc', expectedRevision: 4, action: { ...item, peer: pc.peer, direction: 'deposit' },
    } });
  });
  it('withdraws from the NPC anchor into a character', () => {
    expect(actorTransferIntent(npc, pc, coins)).toEqual({ kind: 'npc.inventory', data: {
      tokenId: 'npc', expectedRevision: 4, action: { ...coins, peer: pc.peer, direction: 'withdraw' },
    } });
  });
  it('preserves both revisions for NPC to NPC transfers', () => {
    expect(actorTransferIntent(npc, second, item)?.data).toEqual({ tokenId: 'npc', expectedRevision: 4, action: { ...item, peer: second.peer, direction: 'withdraw' } });
  });
  it('keeps the open NPC as anchor when receiving from another NPC', () => {
    expect(actorTransferIntent(second, npc, item, npc.key)?.data).toEqual({ tokenId: 'npc', expectedRevision: 4, action: { ...item, peer: second.peer, direction: 'deposit' } });
    expect(actorTransferIntent(second, npc, coins, npc.key)?.data).toEqual({ tokenId: 'npc', expectedRevision: 4, action: { ...coins, peer: second.peer, direction: 'deposit' } });
  });
  it('rejects same actor, unsupported PC to PC, stale stock and unavailable items', () => {
    expect(actorTransferIntent(pc, pc, item)).toBeUndefined();
    expect(actorTransferIntent(pc, { ...pc, key: 'character:other', peer: { kind: 'character', characterId: 'other' } }, item)).toBeUndefined();
    expect(actorTransferIntent(pc, npc, { ...item, expectedQuantity: 4 })).toBeUndefined();
    expect(actorTransferIntent(pc, npc, { ...coins, expectedQuantity: 10 })).toBeUndefined();
    expect(actorTransferIntent(pc, npc, { ...item, quantity: 0 })).toBeUndefined();
    expect(actorTransferIntent(pc, npc, { ...item, quantity: 4 })).toBeUndefined();
    expect(actorTransferIntent({ ...pc, inventory: { ...stock, items: [] } }, npc, item)).toBeUndefined();
    expect(actorTransferIntent({ ...pc, inventory: { ...stock, items: stock.items.map(entry => ({ ...entry, equipped: true })) } }, npc, item)).toBeUndefined();
  });
});
