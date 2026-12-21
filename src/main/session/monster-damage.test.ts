import { randomUUID } from 'node:crypto';
import { type DamageType, loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type ChatEntry, SessionStateSchema } from '../../shared/protocol';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Traços de monstro que reagem ao dano e ao turno (nota 0094): absorção,
 * Undead Fortitude, Aversion to Fire, Regeneration, Swarm, Corrosive Form,
 * Barbed Hide e Berserk. A Ana controla o Herói (um goblin). Os dados saem
 * da fila `queue`; vazia, o dado dá `fallback` (no máximo, o número de faces).
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';

type Kind = ChatEntry['kind'];
type EntryOf<K extends Kind> = Extract<ChatEntry, { kind: K }>;

function table(fallback = 4) {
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
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Campo', width: 30, height: 30 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  const id = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const place = (name: string, monsterId: string, x: number, y: number, ownerIds: string[] = []) => {
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: x * 100, y: y * 100 }, size: 'medium', monsterId, ownerIds } });
    return id(name);
  };
  const hero = place('Herói', 'goblin_warrior', 10, 10, [ANA.playerId]);
  const token = (tokenId: string) => {
    const found = session.state.tokens[tokenId];
    if (!found) throw new Error(tokenId);
    return found;
  };
  const last = <K extends Kind>(kind: K): EntryOf<K> | undefined => session.state.chat.findLast((e): e is EntryOf<K> => e.kind === kind);
  const hurt = (tokenId: string, amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId }, change: { kind: 'damage', amount } } });
  const heal = (tokenId: string, amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId }, change: { kind: 'healing', amount } } });
  /** Uma armadilha que ninguém salva (CD 30), com o dano proposto; aplica a proposta do alvo. */
  const blast = (tokenId: string, dice: string, type: DamageType): IntentOutcome | undefined => {
    session.handle(GM.playerId, {
      kind: 'save.force',
      data: { source: { custom: { name: 'Armadilha', ability: 'dex', dc: 30, damage: [{ dice, type }], onSuccess: 'none' } }, targetTokenIds: [tokenId], visibility: 'public' },
    });
    const proposal = Object.values(session.state.proposals).find((p) => p.targetTokenId === tokenId);
    return proposal ? session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: proposal.id } }) : undefined;
  };
  const attack = (from: string, actionId: string, target: string): EntryOf<'attack_roll'> | undefined => {
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: from, actionId }, targetTokenId: target, visibility: 'public' } });
    return last('attack_roll');
  };
  /** Combate com a ordem da lista (as iniciativas rolam 20, 10, …). */
  const fight = (...tokenIds: string[]) => {
    queue.push(...tokenIds.map((_, i) => 20 - 10 * i));
    session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds } });
  };
  const next = () => session.handle(GM.playerId, { kind: 'combat.next', data: {} });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, hero, id, place, token, last, hurt, heal, blast, attack, fight, next, valid };
}

describe('HostSession: monster traits that react to damage and turns (note 0094)', () => {
  it('Lightning Absorption: the immune golem heals by the damage before its defenses', () => {
    const t = table();
    const mound = t.place('Monte', 'shambling_mound', 5, 5);
    t.hurt(mound, 20);
    // 2d6 de raio = 8: a Imunidade zera o dano, mas a proposta existe para a cura.
    expect(t.blast(mound, '2d6', 'lightning')).toBeDefined();
    expect(t.token(mound).hp?.damage).toBe(12);
    expect(t.last('damage_applied')).toMatchObject({ amount: 0, notes: ['Lightning Absorption: +8 PV'] });
    expect(t.valid()).toBe(true);
  });

  it('Undead Fortitude: the save at 0 HP keeps the zombie at 1 HP, not against Radiant damage', () => {
    const t = table();
    const zombie = t.place('Zumbi', 'zombie', 5, 5);
    t.hurt(zombie, 14);
    // 1d6 = 6 (CD 11), a armadilha falha com 1 e o Undead Fortitude rola 15 (+3).
    t.queue.push(6, 1, 15);
    t.blast(zombie, '1d6', 'bludgeoning');
    expect(t.last('save_roll')).toMatchObject({ label: 'Undead Fortitude', ability: 'con', dc: 11, failure: { zeroHp: true }, results: [{ success: true, total: 18 }] });
    expect(t.token(zombie)).toMatchObject({ hp: { max: 15, damage: 14 }, dead: false });
    expect(t.last('damage_applied')?.notes).not.toContain('Zumbi caiu a 0 PV');
    t.queue.push(3, 1);
    t.blast(zombie, '1d6', 'radiant');
    expect(t.token(zombie).dead).toBe(true);
    expect(t.last('damage_applied')?.notes).toEqual(expect.arrayContaining(['Zumbi caiu a 0 PV', expect.stringMatching(/^Undead Fortitude não vale: dano /)]));
    expect(t.valid()).toBe(true);
  });

  it('Undead Fortitude: a failed save leaves the zombie at 0 HP', () => {
    const t = table();
    const zombie = t.place('Zumbi', 'zombie', 5, 5);
    t.hurt(zombie, 14);
    t.queue.push(6, 1, 2);
    t.blast(zombie, '1d6', 'slashing');
    expect(t.last('save_roll')?.results[0]?.success).toBe(false);
    expect(t.token(zombie).dead).toBe(true);
  });

  it('Aversion to Fire: Disadvantage on its attacks until the end of its next turn', () => {
    const t = table();
    const golem = t.place('Golem', 'flesh_golem', 11, 10);
    t.fight(t.hero, golem);
    t.blast(golem, '1d6', 'fire');
    const combat = t.session.state.combat;
    expect(t.token(golem).spellEffects).toMatchObject([{ name: 'Aversion to Fire', until: { at: 'turn_end', tokenId: golem, round: combat?.round } }]);
    expect(t.last('damage_applied')?.notes).toContain('Aversion to Fire: até o fim do próximo turno de Golem');
    expect(t.attack(golem, 'slam', t.hero)).toMatchObject({ mode: 'disadvantage', disadvantage: ['Aversion to Fire'] });
    t.next();
    expect(t.token(golem).spellEffects).toHaveLength(1);
    t.next();
    expect(t.token(golem).spellEffects).toEqual([]);
    expect(t.valid()).toBe(true);
  });

  it('Regeneration: heals at the start of the turn, not after Fire, and even from 0 HP', () => {
    const t = table();
    const troll = t.place('Troll', 'troll', 11, 10);
    t.fight(t.hero, troll);
    t.hurt(troll, 30);
    t.next();
    expect(t.last('turn_trigger')).toMatchObject({ on: 'turn_start', name: 'Troll', items: [{ source: 'Regeneration', healed: 15 }] });
    expect(t.token(troll).hp?.damage).toBe(15);
    t.blast(troll, '1d6', 'fire');
    expect(t.token(troll).spellEffects).toMatchObject([{ name: 'Regeneration (suspensa)' }]);
    t.next();
    t.next();
    expect(t.last('turn_trigger')).toMatchObject({ name: 'Troll', items: [{ source: 'Regeneration (suspensa)', text: 'Não funciona neste turno' }] });
    expect(t.token(troll).hp?.damage).toBe(19);
    // A 0 PV, o Troll regenera no turno seguinte (a marca acabou no fim do turno dele).
    t.hurt(troll, 94);
    expect(t.token(troll).dead).toBe(true);
    t.next();
    expect(t.token(troll).spellEffects).toEqual([]);
    t.next();
    expect(t.token(troll)).toMatchObject({ hp: { damage: 79 }, dead: false });
    expect(t.valid()).toBe(true);
  });

  it('Regeneration of the Shield Guardian needs at least 1 HP', () => {
    const t = table();
    const guardian = t.place('Guardião', 'shield_guardian', 11, 10);
    t.fight(t.hero, guardian);
    t.hurt(guardian, 500);
    t.next();
    expect(t.token(guardian).dead).toBe(true);
    expect(t.last('turn_trigger')).toBeUndefined();
  });

  it('Swarm: the healing of a spell does not reach it', () => {
    const t = table();
    const rats = t.place('Ratos', 'swarm_of_rats', 5, 5);
    const naga = t.place('Naga', 'guardian_naga', 8, 8);
    t.hurt(rats, 10);
    t.session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: naga, spellId: 'cure_wounds' } });
    const cast = t.last('spell_cast');
    expect(applied(t.session.handle(GM.playerId, { kind: 'spell.effect', data: { entryId: cast?.id ?? '', part: 0, targetTokenIds: [rats] } }))).toBe(true);
    expect(t.last('spell_applied')?.results[0]?.notes).toEqual(['Swarm: não recupera PV']);
    expect(t.token(rats).hp?.damage).toBe(10);
  });

  it('Corrosive Form: Acid damage on whoever hits the pudding in melee; a ranged hit only reminds', () => {
    const t = table(20);
    const pudding = t.place('Pudim', 'black_pudding', 11, 10);
    const goblin = t.place('Goblin', 'goblin_warrior', 12, 10);
    const hit = t.attack(goblin, 'scimitar', pudding);
    expect(hit?.hit).toBe(true);
    expect(hit?.reminders).toContain('Corrosive Form: munição não mágica é destruída; arma não mágica sofre -1 cumulativo nos ataques (destruída em -5; Mending remove)');
    const burn = t.last('trait_damage');
    expect(burn).toMatchObject({ of: hit?.id, traitName: 'Corrosive Form', sourceName: 'Pudim', group: { dice: '1d8', type: 'acid', total: 8 }, results: [{ targetTokenId: goblin, total: 8 }] });
    expect(Object.values(t.session.state.proposals).some((p) => p.entryId === burn?.id && p.targetTokenId === goblin && p.amount === 8)).toBe(true);
    const shot = t.attack(goblin, 'shortbow', pudding);
    expect(shot?.reminders).toHaveLength(1);
    expect(t.session.state.chat.filter((e) => e.kind === 'trait_damage')).toHaveLength(1);
    expect(t.valid()).toBe(true);
  });

  it('Barbed Hide: damage on the creature the devil grapples at the start of its turn', () => {
    const t = table(20);
    const devil = t.place('Diabo', 'barbed_devil', 11, 10);
    t.attack(devil, 'claws', t.hero);
    expect(t.token(t.hero).conditions.active).toMatchObject([{ condition: 'grappled', by: devil }]);
    t.fight(t.hero, devil);
    t.queue.push(7);
    t.next();
    expect(t.last('trait_damage')).toMatchObject({ traitName: 'Barbed Hide', sourceTokenId: devil, group: { dice: '1d10', type: 'piercing', total: 7 }, results: [{ targetTokenId: t.hero, total: 7 }] });
    expect(t.valid()).toBe(true);
  });

  it('Berserk: rolls while Bloodied; the state stays until it is not Bloodied anymore', () => {
    const t = table();
    const golem = t.place('Golem', 'clay_golem', 11, 10);
    t.fight(t.hero, golem);
    t.hurt(golem, 70);
    t.queue.push(3);
    t.next();
    expect(t.last('turn_trigger')?.items).toEqual([{ source: 'Berserk', text: 'Rolou 3 em 1d6 (precisa de 6)', roll: { rolls: [{ sides: 6, value: 3 }], total: 3 } }]);
    expect(t.session.viewFor(ANA.playerId).chat.findLast(e => e.kind === 'turn_trigger')?.items[0]?.roll?.total).toBe(3);
    t.next();
    t.queue.push(6);
    t.session.handle(GM.playerId, { kind: 'fog.manual.paint', data: { mapId: t.token(golem).mapId, mode: 'cover', cells: [{ x: 11, y: 10 }] } });
    const start = t.next();
    expect(t.last('turn_trigger')?.items).toEqual([{ source: 'Berserk', text: 'Rolou 6 em 1d6: Ataca a criatura mais próxima que vê; sem ninguém ao alcance, um objeto', roll: { rolls: [{ sides: 6, value: 6 }], total: 6 } }]);
    expect(t.session.viewFor(ANA.playerId).chat.findLast(e => e.kind === 'turn_trigger')?.items[0]).not.toHaveProperty('roll');
    if (!start.change) throw new Error('Turno não avançou');
    const patch = t.session.patchFor(start.change, ANA.playerId);
    expect(patch.ops.some(op => JSON.stringify(op).includes('"kind":"turn_trigger"'))).toBe(true);
    expect(patch.ops.some(op => JSON.stringify(op).includes('"rolls"'))).toBe(false);
    expect(t.token(golem).spellEffects).toMatchObject([{ name: 'Berserk' }]);
    t.next();
    t.next();
    expect(t.last('turn_trigger')?.items).toEqual([{ source: 'Berserk', text: 'Ataca a criatura mais próxima que vê; sem ninguém ao alcance, um objeto' }]);
    t.heal(golem, 70);
    t.next();
    t.next();
    expect(t.last('turn_trigger')?.items).toEqual([{ source: 'Berserk', text: 'O estado acaba' }]);
    expect(t.token(golem).spellEffects).toEqual([]);
    expect(t.valid()).toBe(true);
  });
});
