import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type ChatEntry, SessionStateSchema } from '../../shared/protocol';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Reações dos monstros (nota 0095): Parry, Riposte, Protection, Shield
 * (Protective Magic), Reflexive Antennae e Burst of Ingenuity, pelo mestre,
 * depois, na entrada do chat. A Ana controla o Herói (um goblin). Os dados
 * saem da fila `queue`; vazia, o dado dá `fallback`.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);
const block = (id: string) => {
  const found = compendium.creatures.find((c) => c.id === id);
  if (!found) throw new Error(id);
  return found;
};
const toHit = (monsterId: string, actionId: string): number => {
  const action = block(monsterId).actions.find((a) => a.id === actionId);
  return action?.kind === 'attack' ? action.toHit : 0;
};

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
  /** Um ataque cujo d20 dá `natural`. */
  const attack = (from: string, actionId: string, target: string, natural: number): EntryOf<'attack_roll'> => {
    queue.push(natural);
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: from, actionId }, targetTokenId: target, visibility: 'public' } });
    const entry = last('attack_roll');
    if (!entry) throw new Error('sem ataque');
    return entry;
  };
  /** Um ataque do goblin `from` que acerta `target` com o total igual à CA. */
  const justHit = (from: string, target: string, actionId = 'scimitar') => attack(from, actionId, target, block(token(target).monsterId ?? '').ac - toHit('goblin_warrior', actionId));
  const react = (tokenId: string, actionId: string, entryId: string, targetTokenId?: string, playerId = GM.playerId) =>
    session.handle(playerId, { kind: 'monster.react', data: { tokenId, actionId, entryId, ...(targetTokenId !== undefined ? { targetTokenId } : {}) } });
  const fight = (...tokenIds: string[]) => {
    queue.push(...tokenIds.map((_, i) => 20 - 6 * i));
    session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds } });
  };
  const next = () => session.handle(GM.playerId, { kind: 'combat.next', data: {} });
  const proposalOf = (entryId: string) => Object.values(session.state.proposals).find((p) => p.entryId === entryId);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, hero, id, place, token, last, attack, justHit, react, fight, next, proposalOf, valid };
}

describe('HostSession: monster reactions (note 0095)', () => {
  it('Parry: +3 AC against the melee hit turns it into a miss and drops the proposed damage', () => {
    const t = table();
    const gladiator = t.place('Gladiador', 'gladiator', 11, 10);
    const goblin = t.place('Goblin', 'goblin_warrior', 12, 10);
    const hit = t.justHit(goblin, gladiator);
    expect(hit).toMatchObject({ hit: true, range: 'melee', attackerTokenId: goblin });
    expect(t.proposalOf(hit.id)).toBeDefined();
    expect(applied(t.react(gladiator, 'parry', hit.id))).toBe(true);
    const ac = block('gladiator').ac;
    expect(t.last('monster_reaction')).toMatchObject({
      entryOf: hit.id,
      tokenId: gladiator,
      actionName: 'Parry',
      hit: { before: true, after: false },
      notes: [`CA ${ac} → ${ac + 3}`, 'Agora erra: o dano proposto saiu', 'Só segurando uma arma', 'Fora do combate: confiram se a Reação já foi usada nesta rodada'],
    });
    expect(t.proposalOf(hit.id)).toBeUndefined();
    expect(reason(t.react(gladiator, 'parry', hit.id))).toBe('Esta rolagem já foi mudada');
    expect(t.valid()).toBe(true);
  });

  it('Parry only for the monster that was hit in melee, after a hit, and a 20 still hits', () => {
    const t = table();
    const gladiator = t.place('Gladiador', 'gladiator', 11, 10);
    const goblin = t.place('Goblin', 'goblin_warrior', 12, 10);
    expect(reason(t.react(gladiator, 'parry', t.justHit(goblin, gladiator, 'shortbow').id))).toBe('Parry: só contra ataque corpo a corpo');
    expect(reason(t.react(gladiator, 'parry', t.justHit(goblin, t.hero).id))).toBe('Parry: só quando Gladiador é atingido');
    expect(reason(t.react(gladiator, 'parry', t.attack(goblin, 'scimitar', gladiator, 1).id))).toBe('Só depois de um acerto');
    const crit = t.attack(goblin, 'scimitar', gladiator, 20);
    expect(applied(t.react(gladiator, 'parry', crit.id))).toBe(true);
    expect(t.last('monster_reaction')?.hit).toEqual({ before: true, after: true });
    expect(t.proposalOf(crit.id)).toBeDefined();
  });

  it('Riposte: on the miss, the pirate attacks back with the Rapier', () => {
    const t = table();
    const pirate = t.place('Pirata', 'pirate_captain', 11, 10);
    const goblin = t.place('Goblin', 'goblin_warrior', 12, 10);
    const hit = t.justHit(goblin, pirate);
    t.queue.push(15);
    expect(applied(t.react(pirate, 'riposte', hit.id))).toBe(true);
    expect(t.last('monster_reaction')?.notes).toContain('Rapier contra Goblin');
    expect(t.last('attack_roll')).toMatchObject({ attackerName: 'Pirata', label: 'Rapier', targetTokenId: goblin, natural: 15 });
  });

  it('Protection: +5 AC on the protected creature until the start of the guardian turn, one Reaction per round', () => {
    const t = table();
    const guardian = t.place('Guardião', 'shield_guardian', 11, 10);
    const goblin = t.place('Goblin', 'goblin_warrior', 10, 11);
    t.fight(goblin, guardian, t.hero);
    const hit = t.justHit(goblin, t.hero);
    expect(applied(t.react(guardian, 'protection', hit.id))).toBe(true);
    expect(t.last('monster_reaction')).toMatchObject({ target: { tokenId: t.hero, name: 'Herói' }, hit: { before: true, after: false } });
    expect(t.token(t.hero).spellEffects).toMatchObject([{ name: 'Protection (Guardião)', effects: [{ type: 'flat_bonus', target: 'ac', value: 5 }], until: { at: 'turn_start', tokenId: guardian } }]);
    expect(t.session.state.combat?.usedReactions).toEqual([{ tokenId: guardian, round: 1 }]);
    // O ataque seguinte já enfrenta a CA a mais.
    const second = t.justHit(goblin, t.hero);
    expect(second.hit).toBe(false);
    const third = t.attack(goblin, 'scimitar', t.hero, 20);
    expect(reason(t.react(guardian, 'protection', third.id))).toBe('Guardião já usou a Reação: ela volta no início do próximo turno');
    t.next();
    expect(t.session.state.combat?.usedReactions).toEqual([]);
    expect(t.token(t.hero).spellEffects).toEqual([]);
    expect(t.valid()).toBe(true);
  });

  it('Protection needs the protected creature within 5 feet', () => {
    const t = table();
    const guardian = t.place('Guardião', 'shield_guardian', 20, 20);
    const goblin = t.place('Goblin', 'goblin_warrior', 10, 11);
    expect(reason(t.react(guardian, 'protection', t.justHit(goblin, t.hero).id))).toBe('Protection: Herói está a mais de 5 ft de Guardião');
  });

  it('Protective Magic (Shield) spends one of the 3 daily uses; Reflexive Antennae uses Antennae on the attacker', () => {
    const t = table();
    const mage = t.place('Mago', 'mage', 11, 10);
    const goblin = t.place('Goblin', 'goblin_warrior', 12, 10);
    expect(applied(t.react(mage, 'protective_magic', t.justHit(goblin, mage).id))).toBe(true);
    expect(t.token(mage).uses.spent).toEqual({ protective_magic: 1 });
    const rust = t.place('Ferrugem', 'rust_monster', 9, 10);
    expect(applied(t.react(rust, 'reflexive_antennae', t.justHit(goblin, rust).id))).toBe(true);
    expect(t.last('save_roll')).toMatchObject({ actorName: 'Ferrugem', label: 'Antennae', results: [{ targetTokenId: goblin }] });
  });

  it('Burst of Ingenuity: +2 on the save of a creature within 30 feet turns the failure into a success', () => {
    const t = table();
    const sphinx = t.place('Esfinge', 'sphinx_of_wonder', 12, 10);
    const trap = (dc: number, target = t.hero) => {
      t.queue.push(10);
      t.session.handle(GM.playerId, {
        kind: 'save.force',
        data: { source: { custom: { name: 'Armadilha', ability: 'dex', dc, damage: [], onSuccess: 'none' } }, targetTokenIds: [target], visibility: 'public' },
      });
      const entry = t.last('save_roll');
      if (!entry) throw new Error('sem salvaguarda');
      return entry;
    };
    // O total com 10 no d20; depois, a CD um acima dele: falha por 1.
    const total = trap(30).results[0]?.total ?? 0;
    const save = trap(total + 1);
    expect(save.results[0]?.success).toBe(false);
    expect(reason(t.react(sphinx, 'burst_of_ingenuity', save.id))).toBe('Escolha o alvo da salvaguarda');
    expect(applied(t.react(sphinx, 'burst_of_ingenuity', save.id, t.hero))).toBe(true);
    expect(t.last('monster_reaction')).toMatchObject({ target: { tokenId: t.hero }, notes: expect.arrayContaining([`+2: ${total} → ${total + 2}`, 'Herói: CD ' + String(total + 1) + ', agora salva']) as unknown });
    expect(t.token(sphinx).uses.spent).toEqual({ burst_of_ingenuity: 1 });
    const far = t.place('Longe', 'goblin_warrior', 29, 29);
    expect(reason(t.react(sphinx, 'burst_of_ingenuity', trap(15, far).id, far))).toBe('Burst of Ingenuity: Longe está a mais de 30 ft de Esfinge');
  });

  it('only the GM or whoever controls the monster', () => {
    const t = table();
    const gladiator = t.place('Gladiador', 'gladiator', 11, 10);
    const goblin = t.place('Goblin', 'goblin_warrior', 12, 10);
    expect(reason(t.react(gladiator, 'parry', t.justHit(goblin, gladiator).id, undefined, ANA.playerId))).toBe('Você não controla este token');
  });
});
