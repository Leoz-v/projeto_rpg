import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type ChatEntry, SessionStateSchema } from '../../shared/protocol';
import { HostSession } from './executor';

/**
 * Auras dos monstros pela distância no mapa (nota 0100). O Herói é um goblin
 * da Ana (o lado dos jogadores). Os dados saem da fila `queue`; vazia, `fallback`.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

type Kind = ChatEntry['kind'];
type EntryOf<K extends Kind> = Extract<ChatEntry, { kind: K }>;

function table(fallback = 1) {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? fallback) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (steps) => steps,
    itemProblems: () => [],
    characterSheet: () => undefined,
    monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id) => compendium.creatures.find((c) => c.id === id),
    item: () => undefined,
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Campo', width: 40, height: 40 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  const place = (name: string, monsterId: string, x: number, y: number, size: 'medium' | 'large' = 'medium', ownerIds: string[] = []) => {
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: x * 100, y: y * 100 }, size, monsterId, ownerIds } });
    return Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  };
  const hero = place('Herói', 'goblin_warrior', 10, 10, 'medium', [ANA.playerId]);
  const fight = (...tokenIds: string[]) => {
    queue.push(...tokenIds.map((_, i) => 20 - 5 * i));
    session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds } });
  };
  const next = () => session.handle(GM.playerId, { kind: 'combat.next', data: {} });
  const all = <K extends Kind>(kind: K): EntryOf<K>[] => session.state.chat.filter((e): e is EntryOf<K> => e.kind === kind);
  const active = (tokenId: string) => session.state.tokens[tokenId]?.conditions.active ?? [];
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, hero, place, fight, next, all, active, valid };
}

describe('HostSession: monster auras (note 0100)', () => {
  it('Fire Aura: damage on who is in the Emanation at the end of the owner turn', () => {
    const t = table(3);
    const balor = t.place('Balor', 'balor', 11, 10, 'large');
    const far = t.place('Longe', 'goblin_warrior', 20, 20);
    t.fight(balor, t.hero, far);
    t.next();
    const burns = t.all('trait_damage');
    expect(burns).toHaveLength(1);
    expect(burns[0]).toMatchObject({ traitName: 'Fire Aura', sourceTokenId: balor, group: { dice: '3d8', type: 'fire', total: 9 }, results: [{ targetTokenId: t.hero }] });
    expect(t.valid()).toBe(true);
  });

  it('Fear Aura: only enemies starting the turn inside; Frightened on a failure, immune after a success', () => {
    const t = table();
    const fiend = t.place('Pit Fiend', 'pit_fiend', 12, 10, 'large');
    const ally = t.place('Aliado', 'goblin_warrior', 11, 13);
    t.fight(fiend, t.hero, ally);
    t.next();
    const [first] = t.all('save_roll');
    expect(first).toMatchObject({ label: 'Fear Aura (Pit Fiend)', ability: 'wis', dc: 21, results: [{ targetTokenId: t.hero, success: false }] });
    expect(t.active(t.hero)).toMatchObject([{ condition: 'frightened', by: fiend, fromSave: first?.id, until: { at: 'turn_start', tokenId: t.hero } }]);
    // O aliado do Pit Fiend não rola.
    t.next();
    expect(t.all('save_roll')).toHaveLength(1);
    expect(t.valid()).toBe(true);
  });

  it('Stench of the ghast: immune after a success', () => {
    const t = table();
    const ghast = t.place('Ghast', 'ghast', 11, 10);
    t.fight(ghast, t.hero);
    t.next();
    expect(t.all('save_roll')[0]).toMatchObject({ label: 'Stench (Ghast)', dc: 10, results: [{ success: false }] });
    expect(t.active(t.hero).map((c) => c.condition)).toEqual(['poisoned']);
    t.next();
    t.queue.push(20);
    t.next();
    expect(t.all('save_roll').at(-1)?.results[0]?.success).toBe(true);
    t.next();
    t.next();
    expect(t.all('save_roll')).toHaveLength(2);
  });

  it('Stench of the hezrou has no immunity; Gibbering adds the d8 table on a failure', () => {
    const t = table();
    const hezrou = t.place('Hezrou', 'hezrou', 11, 10, 'large');
    t.fight(hezrou, t.hero);
    t.next();
    t.next();
    t.next();
    expect(t.all('save_roll').filter((e) => e.label === 'Stench (Hezrou)')).toHaveLength(2);
    expect(t.active(t.hero).map((c) => c.condition)).toContain('poisoned');

    const g = table();
    const mouther = g.place('Boca', 'gibbering_mouther', 13, 10);
    g.fight(mouther, g.hero);
    g.next();
    expect(g.all('save_roll')[0]).toMatchObject({ label: 'Gibbering (Boca)', results: [{ success: false }] });
    expect(g.all('turn_trigger').at(-1)?.items[0]?.text).toMatch(/^Na falha, role 1d8/);
  });

  it('Death Burst (note 0101): the save in the Emanation when the mephit dies, also by the GM HP change', () => {
    const t = table(1);
    const mephit = t.place('Mefite', 'magma_mephit', 11, 10);
    const far = t.place('Longe', 'goblin_warrior', 20, 20);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: mephit }, change: { kind: 'damage', amount: 100 } } });
    const [burst] = t.all('save_roll');
    expect(burst).toMatchObject({ label: 'Death Burst (Mefite)', ability: 'dex', dc: 11, onSuccess: 'half', results: [{ targetTokenId: t.hero, success: false }] });
    expect(burst?.results.some((r) => r.targetTokenId === far)).toBe(false);
    expect(Object.values(t.session.state.proposals).some((p) => p.entryId === burst?.id && p.targetTokenId === t.hero)).toBe(true);
    expect(t.valid()).toBe(true);
  });

  it("Mucus Cloud: the save at the end of the aboleth turn, only underwater (the curse is note 0137's)", () => {
    const t = table(1);
    const aboleth = t.place('Aboleth', 'aboleth', 11, 10, 'large');
    t.session.handle(GM.playerId, { kind: 'token.underwater', data: { tokenIds: [aboleth], underwater: true } });
    t.fight(aboleth, t.hero);
    t.next();
    expect(t.all('save_roll')[0]).toMatchObject({ label: 'Mucus Cloud (Aboleth)', ability: 'con', dc: 14, results: [{ targetTokenId: t.hero, success: false }] });
  });

  it('Aura of Authority: Advantage for the allies of the hobgoblin within 10 feet', () => {
    const t = table(10);
    t.place('Capitão', 'hobgoblin_captain', 5, 5);
    const near = t.place('Perto', 'goblin_warrior', 6, 7);
    const far = t.place('Longe', 'goblin_warrior', 20, 20);
    const attack = (from: string) => {
      t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: from, actionId: 'scimitar' }, targetTokenId: t.hero, visibility: 'public' } });
      return t.all('attack_roll').at(-1);
    };
    expect(attack(near)).toMatchObject({ mode: 'advantage', advantage: ['Aura of Authority (Capitão)'] });
    expect(attack(far)?.mode).toBe('normal');
  });

  it('Paralyzing Breath: a save in a Cone; the first failure is Incapacitated until the save repeated at the end of the target next turn (note 0145)', () => {
    const t = table(1);
    const dragon = t.place('Dragão', 'young_silver_dragon', 5, 10, 'large');
    t.fight(dragon, t.hero);
    t.session.handle(GM.playerId, { kind: 'save.force', data: { source: { tokenId: dragon, actionId: 'paralyzing_breath' }, targetTokenIds: [t.hero], visibility: 'public' } });
    expect(t.active(t.hero)).toMatchObject([{ condition: 'incapacitated' }]);
    expect(t.active(t.hero)[0]?.until).toBeUndefined();
  });
});
