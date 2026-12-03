import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import type { DamageType } from 'rules-engine/schemas';
import { type ChatEntry, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Monstros que criam criaturas (nota 0120): Animate Trees, Create Specter,
 * Split e Loathsome Limbs.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);
const cell = (x: number, y: number) => ({ x: x * 100, y: y * 100 });

function table(monsters: { name: string; monsterId: string; size: 'small' | 'medium' | 'large' | 'huge'; at: { x: number; y: number } }[]) {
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
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 30, height: 30 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  for (const m of monsters) session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: m.name, position: m.at, size: m.size, monsterId: m.monsterId } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name);
  const id = (name: string) => token(name)?.id ?? '';
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const place = (summoner: string, actionId: string, at: { x: number; y: number }[], as = GM.playerId) =>
    session.handle(as, { kind: 'summon.place', data: { from: { tokenId: id(summoner), actionId }, mapId, picks: at.map((p) => ({ at: p, monsterId: actionId === 'animate_trees' ? 'treant' : 'specter' })) } });
  /** Dano por tipo, aplicado pelo mestre (a salvaguarda falha: CD 40). */
  const hurt = (name: string, dice: string, type: DamageType, rolls: number[]) => {
    queue.push(1, ...rolls);
    session.handle(GM.playerId, { kind: 'save.force', data: { source: { custom: { name: 'Golpe', ability: 'dex', dc: 40, damage: [{ dice, type }], onSuccess: 'none' } }, targetTokenIds: [id(name)], visibility: 'public' } });
    const proposal = Object.values(session.state.proposals).find((p) => p.targetTokenId === id(name));
    if (proposal) session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: proposal.id } });
    return proposal;
  };
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, mapId, token, id, last, place, hurt, valid };
}

describe('HostSession: Animate Trees and Create Specter (note 0120)', () => {
  it('the GM places up to two trees within 60 feet; they act after the treant and leave when it dies', () => {
    const t = table([
      { name: 'Treant', monsterId: 'treant', size: 'huge', at: cell(5, 5) },
      { name: 'Goblin', monsterId: 'goblin_warrior', size: 'small', at: cell(20, 20) },
    ]);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.id('Goblin'), t.id('Treant')] } });
    expect(reason(t.place('Treant', 'animate_trees', [cell(10, 5)], ANA.playerId))).toBe('Só o mestre pode fazer isso');
    expect(reason(t.place('Treant', 'animate_trees', [cell(10, 5), cell(5, 10), cell(0, 0)]))).toBe('No máximo 2 criatura(s) com estas escolhas');
    expect(reason(t.place('Treant', 'animate_trees', [cell(25, 5)]))).toBe('Treant precisa aparecer a até 60 ft de Treant');
    expect(applied(t.place('Treant', 'animate_trees', [cell(10, 5), cell(5, 10)]))).toBe(true);
    expect(t.token('Treant 1')).toMatchObject({ monsterId: 'treant', ownerIds: [], summon: { by: { tokenId: t.id('Treant') }, source: 'Animate Trees', withSummoner: true } });
    const order = t.session.state.combat?.combatants.map((c) => t.session.state.tokens[c.tokenId]?.name) ?? [];
    expect(order.slice(order.indexOf('Treant'), order.indexOf('Treant') + 3)).toEqual(['Treant', 'Treant 1', 'Treant 2']);
    expect(t.last('summoned')).toMatchObject({ tokenId: t.id('Treant'), summonerName: 'Treant', sourceName: 'Animate Trees' });
    t.session.handle(GM.playerId, { kind: 'token.dead', data: { tokenId: t.id('Treant'), dead: true } });
    expect(t.token('Treant 1')).toBeUndefined();
    expect(t.last('summon_ended')).toMatchObject({ reason: 'summoner_gone' });
    expect(t.valid()).toBe(true);
  });

  it('a wraith controls at most seven specters', () => {
    const t = table([{ name: 'Wraith', monsterId: 'wraith', size: 'medium', at: cell(10, 10) }]);
    const spots = [cell(9, 9), cell(10, 9), cell(11, 9), cell(9, 10), cell(11, 10), cell(9, 11), cell(10, 11)];
    for (const at of spots) expect(applied(t.place('Wraith', 'create_specter', [at]))).toBe(true);
    expect(reason(t.place('Wraith', 'create_specter', [cell(11, 11)]))).toBe('Wraith: no máximo 7 de Create Specter ao mesmo tempo');
    expect(Object.values(t.session.state.tokens).filter((x) => x.monsterId === 'specter')).toHaveLength(7);
  });
});

describe('HostSession: Split (note 0120)', () => {
  it('slashing damage (even when immune) offers the split; the GM splits it in two smaller puddings with half the HP', () => {
    const t = table([{ name: 'Pudding', monsterId: 'black_pudding', size: 'large', at: cell(5, 5) }]);
    // Imune a Cortante: a proposta de 0 ainda chega ao mestre e dispara o Split.
    expect(t.hurt('Pudding', '2d6', 'slashing', [3, 3])).toMatchObject({ amount: 0 });
    const entry = t.last('damage_applied');
    expect(entry?.split).toEqual({ actionId: 'split', name: 'Split' });
    expect(reason(t.session.handle(ANA.playerId, { kind: 'monster.split', data: { entryId: entry?.id ?? '' } }))).toBe('Só o mestre pode fazer isso');
    expect(applied(t.session.handle(GM.playerId, { kind: 'monster.split', data: { entryId: entry?.id ?? '' } }))).toBe(true);
    expect(t.token('Pudding')).toBeUndefined();
    expect(t.token('Pudding (a)')).toMatchObject({ size: 'medium', position: cell(5, 5), hp: { max: 34, damage: 0 } });
    expect(t.token('Pudding (b)')).toMatchObject({ size: 'medium', position: cell(6, 5), hp: { max: 34, damage: 0 } });
    expect(reason(t.session.handle(GM.playerId, { kind: 'monster.split', data: { entryId: entry?.id ?? '' } }))).toBe('Este Split já foi usado');
    expect(t.valid()).toBe(true);
  });

  it('becoming Bloodied by fire also triggers; under 10 HP does not', () => {
    const t = table([{ name: 'Jelly', monsterId: 'ochre_jelly', size: 'large', at: cell(5, 5) }]);
    t.hurt('Jelly', '6d6', 'fire', [5, 5, 5, 5, 5, 5]);
    expect(t.last('damage_applied')?.split).toBeDefined();
    t.hurt('Jelly', '4d6', 'fire', [5, 5, 5, 4]);
    // 52 - 30 - 19 = 3 PV: não divide.
    expect(t.last('damage_applied')?.split).toBeUndefined();
  });
});

describe('HostSession: Loathsome Limbs (note 0120)', () => {
  it('a Bloodied troll that took 15+ slashing loses a limb at the end of the turn, with Exhaustion until it heals', () => {
    const t = table([
      { name: 'Troll', monsterId: 'troll', size: 'large', at: cell(5, 5) },
      { name: 'Goblin', monsterId: 'goblin_warrior', size: 'small', at: cell(20, 20) },
    ]);
    // O troll age primeiro: o turno que acaba é o dele (a Regeneration do início do turno faria os membros crescerem).
    t.queue.push(1, 20);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.id('Goblin'), t.id('Troll')] } });
    // Uns 50 de Cortante: Sangrando.
    t.hurt('Troll', '12d6', 'slashing', [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5]);
    expect(t.session.state.combat?.turnDamage).toEqual([{ tokenId: t.id('Troll'), damageType: 'slashing', amount: 94 - (t.token('Troll')?.hp?.max ?? 0) + (t.token('Troll')?.hp?.damage ?? 0) }]);
    expect(t.token('Troll')?.hp?.damage).toBeGreaterThanOrEqual(47);
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    const limb = t.token('Troll Limb');
    expect(limb).toMatchObject({ monsterId: 'troll_limb', position: cell(5, 5), summon: { by: { tokenId: t.id('Troll') }, source: 'Loathsome Limbs' } });
    expect(t.token('Troll')?.conditions.exhaustion).toBe(1);
    expect(t.session.state.combat?.turnDamage).toBeUndefined();
    const order = t.session.state.combat?.combatants.map((c) => c.tokenId) ?? [];
    expect(order[order.indexOf(t.id('Troll')) + 1]).toBe(limb?.id);
    // O membro age logo depois do turno do troll.
    expect(order[t.session.state.combat?.turn ?? -1]).toBe(limb?.id);
    // Recuperar PV faz os membros crescerem de novo.
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: t.id('Troll') }, change: { kind: 'healing', amount: 5 } } });
    expect(t.token('Troll')?.conditions.exhaustion).toBe(0);
    expect(t.last('condition_changed')).toMatchObject({ change: { kind: 'exhaustion', from: 1, to: 0 }, notes: ['Os membros cresceram de novo'] });
    expect(t.valid()).toBe(true);
  });

  it('less than 15 slashing in the turn keeps the limbs', () => {
    const t = table([{ name: 'Troll', monsterId: 'troll', size: 'large', at: cell(5, 5) }]);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.id('Troll')] } });
    t.hurt('Troll', '10d6', 'fire', [5, 5, 5, 5, 5, 5, 5, 5, 5, 5]);
    t.hurt('Troll', '2d6', 'slashing', [5, 5]);
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.token('Troll Limb')).toBeUndefined();
  });
});
