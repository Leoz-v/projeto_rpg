import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type ChatEntry, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/** Shape-Shift dos monstros, Misty Escape e a troca de bloco (nota 0125). */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const BIA = { playerId: randomUUID(), displayName: 'Bia' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

function table() {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 1) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, compendium).sheet ?? undefined,
    monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id) => compendium.creatures.find((c) => c.id === id),
    item: (id) => compendium.items.find((x) => x.id === id),
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.connect(BIA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  const add = (name: string, monsterId: string, x: number, size: 'medium' | 'small' = 'medium', ownerIds: string[] = []) =>
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size, monsterId, ownerIds } });
  add('Wolfie', 'werewolf', 0, 'medium', [BIA.playerId]);
  add('Vlad', 'vampire', 100);
  add('Lilith', 'succubus', 200);
  add('Goblin', 'goblin_warrior', 300, 'small');
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name);
  const id = (name: string) => token(name)?.id ?? '';
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const shift = (name: string, formId: string | null, as = GM.playerId) => session.handle(as, { kind: 'monster.shift', data: { tokenId: id(name), formId } });
  const attack = (name: string, actionId: string) =>
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: id(name), actionId }, targetTokenId: id('Goblin'), visibility: 'public' } });
  const damage = (name: string, amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: id(name) }, change: { kind: 'damage', amount } } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, token, id, last, shift, attack, damage, valid };
}

describe('HostSession: monster Shape-Shift (note 0125)', () => {
  it('a lycanthrope: the form size and the actions of each form', () => {
    const t = table();
    expect(reason(t.attack('Wolfie', 'bite_wolf_or_hybrid_form_only'))).toBe('Ação de ataque não encontrada no bloco do monstro');
    expect(applied(t.shift('Wolfie', 'wolf', BIA.playerId))).toBe(true);
    expect(t.token('Wolfie')).toMatchObject({ shift: { formId: 'wolf', size: 'medium' }, size: 'medium' });
    expect(t.last('form_changed')).toMatchObject({ tokenId: t.id('Wolfie'), sourceName: 'Shape-Shift', event: 'started', formName: 'Lobo' });
    t.queue.push(15, 3, 3);
    expect(applied(t.attack('Wolfie', 'bite_wolf_or_hybrid_form_only'))).toBe(true);
    expect(reason(t.attack('Wolfie', 'longbow_humanoid_or_hybrid_form_only'))).toBe('Ação de ataque não encontrada no bloco do monstro');
    expect(applied(t.shift('Wolfie', 'hybrid'))).toBe(true);
    expect(t.token('Wolfie')?.size).toBe('large');
    expect(t.last('form_changed')?.event).toBe('changed');
    expect(applied(t.shift('Wolfie', null))).toBe(true);
    expect(t.token('Wolfie')).toMatchObject({ shift: null, size: 'medium' });
    expect(t.last('form_changed')).toMatchObject({ event: 'ended', formName: 'Híbrido' });
    expect(reason(t.shift('Wolfie', null))).toBe('Wolfie já está nesta forma');
    expect(reason(t.shift('Goblin', 'wolf'))).toBe('Goblin não tem Shape-Shift');
    expect(reason(t.shift('Vlad', 'bat', BIA.playerId))).toBe('Você não controla este token');
    expect(t.valid()).toBe(true);
  });

  it('Misty Escape: at 0 HP the vampire becomes mist instead of dying, and stays mist until healed', () => {
    const t = table();
    const vlad = () => t.token('Vlad');
    t.damage('Vlad', 500);
    expect(vlad()).toMatchObject({ dead: false, shift: { formId: 'mist' }, size: 'medium' });
    expect(t.last('form_changed')?.notes[0]).toContain('Misty Escape');
    expect(reason(t.attack('Vlad', 'grave_strike_vampire_form_only'))).toBe('Ação de ataque não encontrada no bloco do monstro');
    expect(reason(t.shift('Vlad', null))).toBe('Vlad a 0 PV não deixa esta forma');
    // O mestre marca morto (sol, água corrente): fica morto.
    t.session.handle(GM.playerId, { kind: 'token.dead', data: { tokenId: vlad()?.id ?? '', dead: true } });
    expect(vlad()?.dead).toBe(true);
    t.session.handle(GM.playerId, { kind: 'token.dead', data: { tokenId: vlad()?.id ?? '', dead: false } });
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: vlad()?.id ?? '' }, change: { kind: 'healing', amount: 1 } } });
    expect(applied(t.shift('Vlad', null))).toBe(true);
    expect(vlad()?.shift).toBeNull();
  });

  it('Succubus Form: the GM swaps the whole block, with the token HP; leaving restores it', () => {
    const t = table();
    const lilith = () => t.token('Lilith');
    const swap = (as: string) => t.session.handle(as, { kind: 'form.start', data: { target: { tokenId: lilith()?.id ?? '' }, monsterId: 'incubus', source: { featureId: 'incubus_form' } } });
    expect(reason(t.session.handle(GM.playerId, { kind: 'form.start', data: { target: { tokenId: lilith()?.id ?? '' }, monsterId: 'vampire', source: { featureId: 'incubus_form' } } }))).toBe(
      'Lilith não troca de bloco para Vampire',
    );
    t.shift('Lilith', 'humanoid_small');
    expect(reason(swap(GM.playerId))).toBe('Lilith precisa voltar à forma verdadeira antes');
    t.shift('Lilith', null);
    expect(applied(swap(GM.playerId))).toBe(true);
    expect(lilith()?.form).toMatchObject({ monsterId: 'incubus', swap: true, locked: true });
    expect(t.session.state.tokens[t.id('Lilith')]?.hp?.max).toBe(compendium.creatures.find((c) => c.id === 'succubus')?.hp.average);
    // O incubus não tem Shape-Shift no SRD.
    expect(reason(t.shift('Lilith', 'humanoid_small'))).toBe('Lilith não tem Shape-Shift');
    expect(applied(t.session.handle(GM.playerId, { kind: 'form.end', data: { target: { tokenId: lilith()?.id ?? '' } } }))).toBe(true);
    expect(lilith()?.form).toBeNull();
  });

  it('a Polymorph hides the Shape-Shift', () => {
    const t = table();
    const wolfie = t.token('Wolfie');
    if (!wolfie) throw new Error('Wolfie');
    const form = { monsterId: 'rat', name: 'Rat', source: { spellId: 'polymorph', entryId: randomUUID() }, sourceName: 'Polymorph', keepItems: false, keepMental: false, spells: false };
    t.session.current = { ...t.session.current, tokens: { ...t.session.current.tokens, [wolfie.id]: { ...wolfie, form } } };
    expect(reason(t.shift('Wolfie', 'wolf'))).toBe('Wolfie não tem Shape-Shift');
  });
});
