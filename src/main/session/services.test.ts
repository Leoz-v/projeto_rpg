import { randomUUID } from 'node:crypto';
import { inventoryEntryProblems, loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type ChatEntry, type SessionCharacter } from '../../shared/protocol';
import { HostSession, type IntentOutcome } from './executor';

/** Pagar um serviço (nota 0130): o Host desconta as moedas, com troco, e registra no chat. */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const BRUNO = { playerId: randomUUID(), displayName: 'Bruno' };

const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

function table(rolls: number[] = []) {
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: () => rolls.shift() ?? 1 },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: () => true,
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: (entry) => inventoryEntryProblems(entry, compendium),
    characterSheet: () => undefined,
    monsterHpMax: () => undefined,
    creature: (id) => compendium.creatures.find((c) => c.id === id),
    item: (id) => compendium.items.find((x) => x.id === id),
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.connect(BRUNO);
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Herói' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = (): Extract<ChatEntry, { kind: 'service_paid' }> | undefined => session.state.chat.findLast((e) => e.kind === 'service_paid');
  return { session, id, character, last };
}

describe('paying for services (note 0130)', () => {
  it('takes the price for the days from the purse, with change, and logs it', () => {
    const t = table();
    t.session.handle(ANA.playerId, { kind: 'inventory.currency', data: { characterId: t.id, currency: { cp: 0, sp: 0, ep: 0, gp: 2, pp: 0 } } });
    t.session.handle(ANA.playerId, { kind: 'inventory.pay', data: { characterId: t.id, itemId: 'inn_stay_modest', quantity: 3 } });
    expect(t.character().inventory.currency).toEqual({ cp: 0, sp: 5, ep: 0, gp: 0, pp: 0 });
    expect(t.last()).toMatchObject({ characterName: 'Herói', itemName: 'Inn Stay (Modest)', quantity: 3, per: 'day', total: { amount: 15, coin: 'sp' } });
    expect(t.character().inventory.items).toEqual([]);
  });

  it('refuses what the purse cannot pay, items that are not services and other players', () => {
    const t = table();
    expect(reason(t.session.handle(ANA.playerId, { kind: 'inventory.pay', data: { characterId: t.id, itemId: 'meal_modest', quantity: 1 } }))).toBe('Herói não tem moedas para pagar');
    expect(reason(t.session.handle(ANA.playerId, { kind: 'inventory.pay', data: { characterId: t.id, itemId: 'rope', quantity: 1 } }))).toBe('Esse item não é um serviço');
    expect(t.session.handle(BRUNO.playerId, { kind: 'inventory.pay', data: { characterId: t.id, itemId: 'lifestyle_wretched', quantity: 1 } }).result.status).toBe('rejected');
    // O estilo de vida miserável é de graça; o mestre paga por qualquer um.
    expect(t.session.handle(GM.playerId, { kind: 'inventory.pay', data: { characterId: t.id, itemId: 'lifestyle_wretched', quantity: 7 } }).result.status).toBe('applied');
    expect(t.last()?.total).toEqual({ amount: 0, coin: 'gp' });
  });

  it('keeps services out of the inventory', () => {
    const t = table();
    expect(reason(t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: 'stabling' } }))).toBe('Stabling é um serviço: pague em vez de guardar.');
    expect(t.session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: t.id, itemId: 'riding_horse' } }).result.status).toBe('applied');
  });
});

describe('trinkets (note 0131)', () => {
  it('rolls 1d100 into the inventory: the owner once, the GM always', () => {
    const t = table([7, 100]);
    expect(t.session.handle(ANA.playerId, { kind: 'trinket.roll', data: { characterId: t.id } }).result.status).toBe('applied');
    expect(t.character().inventory.items.map((e) => e.itemId)).toEqual(['trinket_07']);
    const rolled = t.session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: 'trinket_rolled' }> => e.kind === 'trinket_rolled');
    expect(rolled).toMatchObject({ characterName: 'Herói', roll: 7 });
    expect(rolled?.itemName).toContain('knucklebone dice');
    expect(reason(t.session.handle(ANA.playerId, { kind: 'trinket.roll', data: { characterId: t.id } }))).toBe('Herói já tem uma bugiganga; peça ao mestre para rolar outra');
    expect(t.session.handle(GM.playerId, { kind: 'trinket.roll', data: { characterId: t.id } }).result.status).toBe('applied');
    expect(t.character().inventory.items.map((e) => e.itemId)).toEqual(['trinket_07', 'trinket_100']);
  });
});
