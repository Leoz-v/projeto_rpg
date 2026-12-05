import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/** Combate montado e debaixo d'água (nota 0136). */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown }; inventory: { items: unknown[] } };
const fixture = fighter as Fixture;

function table() {
  // Sem valor na fila, o dado rola 1.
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
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 40, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Herói' } });
  const heroId = Object.keys(session.state.characters)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: heroId, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  for (const itemId of ['longsword', 'heavy_crossbow']) {
    session.handle(GM.playerId, { kind: 'inventory.add', data: { characterId: heroId, itemId } });
    const entry = session.state.characters[heroId]?.inventory.items.find((e) => e.itemId === itemId);
    if (entry) session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: heroId, instanceId: entry.instanceId, equipped: true } });
  }
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Herói', position: { x: 0, y: 0 }, size: 'medium', characterId: heroId, ownerIds: [ANA.playerId] } });
  const monster = (name: string, monsterId: string, x: number, size: 'medium' | 'large', ownerIds: string[] = []) =>
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size, monsterId, ownerIds } });
  monster('Cavalo', 'riding_horse', 100, 'large', [ANA.playerId]);
  monster('Égua', 'warhorse', 1000, 'large');
  monster('Cão', 'hell_hound', 400, 'medium');
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name);
  const id = (name: string) => token(name)?.id ?? '';
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const mount = (rider: string, horse: string, controlled = true, as = ANA.playerId) => session.handle(as, { kind: 'token.mount', data: { riderTokenId: id(rider), mountTokenId: id(horse), controlled } });
  const move = (name: string, x: number, y: number, as = ANA.playerId) => session.handle(as, { kind: 'token.move', data: { tokenId: id(name), to: { x, y } } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, heroId, token, id, last, mount, move, valid };
}

describe('HostSession: mounted and underwater combat (note 0136)', () => {
  it('mounts a larger creature within 5 ft; the controlled mount follows the rider initiative', () => {
    const t = table();
    expect(reason(t.mount('Herói', 'Égua'))).toBe('Só o mestre, ou quem controla os dois tokens, monta');
    expect(reason(t.mount('Herói', 'Égua', true, GM.playerId))).toBe('Égua precisa estar a até 5 ft de Herói');
    expect(reason(t.mount('Herói', 'Cão', true, GM.playerId))).toBe('A montaria precisa ser pelo menos um tamanho maior que quem monta');
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.id('Herói'), t.id('Cavalo')] } });
    expect(applied(t.mount('Herói', 'Cavalo'))).toBe(true);
    expect(t.token('Herói')).toMatchObject({ mounted: { tokenId: t.id('Cavalo'), controlled: true }, position: { x: 150, y: 50 } });
    expect(t.last('mount')).toMatchObject({ event: 'mounted', riderName: 'Herói', mountName: 'Cavalo' });
    expect(t.last('mount')?.notes[0]).toBe('Custa 15 ft de movimento (metade do Deslocamento)');
    const combat = t.session.state.combat;
    const hero = combat?.combatants.findIndex((c) => c.tokenId === t.id('Herói')) ?? -1;
    expect(combat?.combatants[hero + 1]).toMatchObject({ tokenId: t.id('Cavalo'), follows: t.id('Herói') });
    expect(reason(t.mount('Herói', 'Cavalo'))).toBe('Herói já está montado');
    expect(t.valid()).toBe(true);
  });

  it('moves the rider and the mount together; an independent mount moves on its own', () => {
    const t = table();
    t.mount('Herói', 'Cavalo');
    expect(applied(t.move('Cavalo', 300, 200))).toBe(true);
    expect(t.token('Herói')?.position).toEqual({ x: 350, y: 250 });
    expect(applied(t.move('Herói', 450, 250))).toBe(true);
    expect(t.token('Cavalo')?.position).toEqual({ x: 400, y: 200 });
    t.session.handle(ANA.playerId, { kind: 'token.dismount', data: { riderTokenId: t.id('Herói') } });
    expect(t.token('Herói')?.mounted).toBeNull();
    expect(t.last('mount')).toMatchObject({ event: 'dismounted' });
    t.mount('Herói', 'Cavalo', false);
    expect(reason(t.move('Herói', 650, 250))).toBe('Herói monta uma montaria independente: ela se move por conta própria (desmonte para andar)');
  });

  it('rolls DEX DC 10 when the rider or the mount is knocked Prone; on a failure, the rider falls Prone', () => {
    const t = table();
    t.mount('Herói', 'Cavalo');
    t.queue.push(20);
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId: t.id('Cavalo') }, condition: 'prone' } });
    expect(t.last('save_roll')).toMatchObject({ label: 'Cair da montaria', ability: 'dex', dc: 10, results: [{ success: true }] });
    expect(t.token('Herói')?.mounted).not.toBeNull();
    t.session.handle(GM.playerId, { kind: 'condition.remove', data: { target: { tokenId: t.id('Cavalo') }, condition: 'prone' } });
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId: t.id('Cavalo') }, condition: 'prone' } });
    expect(t.last('save_roll')?.results).toMatchObject([{ success: false }]);
    expect(t.token('Herói')?.mounted).toBeNull();
    expect(t.session.state.characters[t.heroId]?.conditions.active.map((c) => c.condition)).toEqual(['prone']);
    expect(t.last('mount')).toMatchObject({ event: 'fell', notes: ['Cavalo ficou Caído', 'Cai Caído num espaço livre a até 5 ft da montaria (mova o token)'] });
    expect(t.valid()).toBe(true);
  });

  it('drops the rider when the mount leaves the table', () => {
    const t = table();
    t.mount('Herói', 'Cavalo');
    t.session.handle(GM.playerId, { kind: 'token.remove', data: { tokenId: t.id('Cavalo') } });
    expect(t.token('Herói')?.mounted).toBeNull();
    expect(t.last('mount')).toMatchObject({ event: 'dismounted', notes: ['A montaria saiu da mesa'] });
  });

  it('impedes weapons underwater and gives everything there Resistance to Fire', () => {
    const t = table();
    expect(reason(t.session.handle(ANA.playerId, { kind: 'token.underwater', data: { tokenIds: [t.id('Herói')], underwater: true } }))).toBe('Só o mestre pode fazer isso');
    t.session.handle(GM.playerId, { kind: 'token.underwater', data: { tokenIds: [t.id('Herói'), t.id('Cão')], underwater: true } });
    const weapon = (itemId: string) => t.session.state.characters[t.heroId]?.inventory.items.find((e) => e.itemId === itemId)?.instanceId ?? '';
    const attack = (instanceId: string) => t.session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: t.heroId, instanceId }, targetTokenId: t.id('Cão'), visibility: 'public' } });
    t.queue.push(10, 10);
    attack(weapon('longsword'));
    expect(t.last('attack_roll')?.disadvantage).toContain("Debaixo d'água: arma corpo a corpo sem deslocamento de natação");
    // A besta pesada (100/400 ft) a 15 ft: Desvantagem; o Cão a mais de 100 ft: erra.
    t.queue.push(10, 10);
    attack(weapon('heavy_crossbow'));
    expect(t.last('attack_roll')?.disadvantage).toContain("Debaixo d'água: ataque à distância");
    t.session.handle(GM.playerId, { kind: 'token.move', data: { tokenId: t.id('Cão'), to: { x: 3000, y: 0 } } });
    t.queue.push(20, 20);
    attack(weapon('heavy_crossbow'));
    expect(t.last('attack_roll')).toMatchObject({ hit: false });
    // O Cão morde o Herói debaixo d'água: perfurante (sem Desvantagem) e o fogo pela metade.
    t.session.handle(GM.playerId, { kind: 'token.move', data: { tokenId: t.id('Cão'), to: { x: 100, y: 0 } } });
    t.queue.length = 0;
    t.queue.push(15, 8, 6);
    t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.id('Cão'), actionId: 'bite' }, targetTokenId: t.id('Herói'), visibility: 'public' } });
    const bite = t.last('attack_roll');
    expect(bite?.disadvantage).toEqual([]);
    expect(bite?.damage?.defenses).toEqual(["Resistência a Fogo: 6 → 3 (Debaixo d'água)"]);
    expect(bite?.damage?.total).toBe(8 + 3 + 3);
    expect(t.valid()).toBe(true);
  });
});
