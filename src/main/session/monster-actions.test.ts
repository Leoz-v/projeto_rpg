import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type ChatEntry, SessionStateSchema } from '../../shared/protocol';
import { HostSession, type IntentOutcome } from './executor';
import { redactEntry } from './visibility';

/**
 * Efeitos diretos das ações de monstro (nota 0097): War Cry, Shimmering
 * Shield, Vanish, Psychic Drain, Rampage e Swallow. O Herói é um goblin da
 * Ana. Os dados saem da fila `queue`; vazia, o dado dá `fallback`.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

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
  const place = (name: string, monsterId: string, x: number, y: number, size: 'small' | 'medium' = 'medium', ownerIds: string[] = []) => {
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: x * 100, y: y * 100 }, size, monsterId, ownerIds } });
    return Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  };
  const hero = place('Herói', 'goblin_warrior', 10, 10, 'medium', [ANA.playerId]);
  const token = (tokenId: string) => {
    const found = session.state.tokens[tokenId];
    if (!found) throw new Error(tokenId);
    return found;
  };
  const last = <K extends Kind>(kind: K): EntryOf<K> | undefined => session.state.chat.findLast((e): e is EntryOf<K> => e.kind === kind);
  const act = (tokenId: string, actionId: string, targetTokenId?: string) =>
    session.handle(GM.playerId, { kind: 'monster.act', data: { tokenId, actionId, ...(targetTokenId !== undefined ? { targetTokenId } : {}) } });
  const fight = (...tokenIds: string[]) => {
    queue.push(...tokenIds.map((_, i) => 20 - 6 * i));
    session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds } });
  };
  const next = () => session.handle(GM.playerId, { kind: 'combat.next', data: {} });
  const active = (tokenId: string) => token(tokenId).conditions.active;
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, hero, place, token, last, act, fight, next, active, valid };
}

describe('HostSession: direct effects of monster actions (note 0097)', () => {
  it('War Cry: temporary HP and Advantage on attacks until the start of the giant turn, on an ally chosen on the map', () => {
    const t = table();
    const giant = t.place('Gigante', 'frost_giant', 5, 5);
    const ally = t.place('Aliado', 'frost_giant', 7, 5);
    t.fight(giant, ally, t.hero);
    // 2d10 + 5 com 4 em cada dado = 13.
    expect(applied(t.act(giant, 'war_cry', ally))).toBe(true);
    const action = t.last('monster_action');
    if (!action) throw new Error('Missing temporary HP roll');
    expect(action).toMatchObject({ actionName: 'War Cry', target: { tokenId: ally }, tempHp: { dice: '2d10+5', total: 13,
      diceTerms: [{ sides: 10, count: 2, total: 8, results: [{ face: 4, status: 'kept' }, { face: 4, status: 'kept' }] }],
    } });
    const viewer = { role: 'player', playerId: ANA.playerId } as const;
    const project = (sees: (id: string) => boolean) => redactEntry(action, viewer, t.session.state.tokens, sees);
    expect(project(() => true)).toEqual(action);
    for (const hidden of [giant, ally]) {
      const projected = project(id => id !== hidden);
      expect(projected).toMatchObject({ tempHp: { rolls: action.tempHp?.rolls, total: 13 } });
      expect(projected).not.toHaveProperty('tempHp.diceTerms');
    }
    expect(t.token(ally).hp?.temp).toBe(13);
    expect(t.token(ally).spellEffects).toMatchObject([{ name: 'War Cry (Gigante)', effects: [{ type: 'advantage', target: 'attack.all' }], until: { at: 'turn_start', tokenId: giant } }]);
    t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: ally, actionId: 'frost_axe' }, targetTokenId: t.hero, visibility: 'public' } });
    expect(t.last('attack_roll')?.advantage).toContain('War Cry (Gigante)');
    // Em si mesmo, sem alvo; a recarga gasta.
    expect(reason(t.act(giant, 'war_cry'))).toMatch(/sem usos/);
    expect(t.valid()).toBe(true);
  });

  it('Shimmering Shield needs the target within 60 feet; the AC bonus lasts until the end of the unicorn turn', () => {
    const t = table();
    const unicorn = t.place('Unicórnio', 'unicorn', 25, 25);
    expect(reason(t.act(unicorn, 'shimmering_shield', t.hero))).toBe('Shimmering Shield: Herói está a mais de 60 ft de Unicórnio');
    t.fight(unicorn, t.hero);
    expect(applied(t.act(unicorn, 'shimmering_shield'))).toBe(true);
    expect(t.token(unicorn).spellEffects).toMatchObject([{ effects: [{ type: 'flat_bonus', target: 'ac', value: 2 }], until: { at: 'turn_end', tokenId: unicorn } }]);
    expect(t.token(unicorn).hp?.temp).toBe(12);
  });

  it('Vanish: the wisp becomes Invisible, only on itself', () => {
    const t = table();
    const wisp = t.place('Fogo-fátuo', 'will_o_wisp', 5, 5);
    expect(reason(t.act(wisp, 'vanish', t.hero))).toBe('Vanish: só em Fogo-fátuo');
    expect(applied(t.act(wisp, 'vanish'))).toBe(true);
    expect(t.active(wisp)).toMatchObject([{ condition: 'invisible' }]);
  });

  it('Rampage and Psychic Drain: the action that follows on the target, and the healing of the aboleth', () => {
    const t = table(10);
    const gnoll = t.place('Gnoll', 'gnoll_warrior', 11, 10);
    expect(applied(t.act(gnoll, 'rampage', t.hero))).toBe(true);
    expect(t.last('attack_roll')).toMatchObject({ attackerName: 'Gnoll', label: 'Rend', targetTokenId: t.hero });
    expect(t.token(gnoll).uses.spent).toEqual({ rampage: 1 });
    const aboleth = t.place('Aboleth', 'aboleth', 12, 12);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: aboleth }, change: { kind: 'damage', amount: 30 } } });
    expect(applied(t.act(aboleth, 'psychic_drain', t.hero))).toBe(true);
    expect(t.last('monster_action')).toMatchObject({ healed: 10, healingRoll: { rolls: [{ sides: 10, value: 10 }], total: 10 } });
    expect(t.token(aboleth).hp?.damage).toBe(20);
    expect(t.last('save_roll')).toMatchObject({ actorName: 'Aboleth', label: 'Consume Memories', results: [{ targetTokenId: t.hero }] });
  });

  it('records rolled healing before the HP cap and shows faces only when appropriate', () => {
    const t = table(10);
    const aboleth = t.place('Aboleth', 'aboleth', 12, 12);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: aboleth }, change: { kind: 'damage', amount: 2 } } });
    expect(applied(t.act(aboleth, 'psychic_drain', t.hero))).toBe(true);
    const healed = t.last('monster_action');
    if (!healed) throw new Error('cura ausente');
    const roll = { rolls: [{ sides: 10, value: 10 }], total: 10,
      diceTerms: [{ sides: 10, count: 1, total: 10, results: [{ face: 10, status: 'kept' }] }] };
    expect(healed).toMatchObject({ healed: 2, healingRoll: roll });
    expect(t.token(aboleth).hp?.damage).toBe(0);
    const viewer = { role: 'player' as const, playerId: ANA.playerId };
    expect(redactEntry(healed, viewer, t.session.state.tokens)).not.toHaveProperty('healingRoll');
    expect(redactEntry(healed, viewer, t.session.state.tokens, id => id === aboleth)).toHaveProperty('healingRoll', roll);
    expect(redactEntry({ ...healed, concealed: [{ tokenId: aboleth, name: 'Aboleth' }] }, viewer, t.session.state.tokens, () => true)).not.toHaveProperty('healingRoll');
    expect(t.valid()).toBe(true);
  });

  it('Swallow with a save: only who the worm grapples; on a failure, swallowed, and the digestion at the start of its turn', () => {
    const t = table(1);
    const worm = t.place('Verme', 'purple_worm', 11, 10);
    expect(reason(t.session.handle(GM.playerId, { kind: 'save.force', data: { source: { tokenId: worm, actionId: 'swallow' }, targetTokenIds: [t.hero], visibility: 'public' } }))).toBe('Herói não está Agarrado por Verme');
    t.queue.push(20);
    t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: worm, actionId: 'bite' }, targetTokenId: t.hero, visibility: 'public' } });
    expect(t.active(t.hero).map((c) => c.condition)).toEqual(['grappled', 'restrained']);
    expect(applied(t.session.handle(GM.playerId, { kind: 'save.force', data: { source: { tokenId: worm, actionId: 'swallow' }, targetTokenIds: [t.hero], visibility: 'public' } }))).toBe(true);
    const save = t.last('save_roll');
    expect(save?.results[0]?.success).toBe(false);
    expect(t.active(t.hero)).toEqual([
      { condition: 'blinded', by: worm, swallowed: true, fromSave: save?.id },
      { condition: 'restrained', by: worm, swallowed: true, fromSave: save?.id },
    ]);
    t.fight(t.hero, worm);
    t.next();
    expect(t.last('trait_damage')).toMatchObject({ traitName: 'Swallow', sourceTokenId: worm, group: { dice: '5d6', type: 'acid', total: 5 }, results: [{ targetTokenId: t.hero, total: 5 }] });
    expect(t.valid()).toBe(true);
  });

  it('Swallow of the Remorhaz digests Acid and Fire; the frog swallows without a save and digests at the end of its turn', () => {
    const t = table(2);
    const remorhaz = t.place('Remorhaz', 'remorhaz', 11, 10);
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId: t.hero }, condition: 'grappled' } });
    t.session.handle(GM.playerId, { kind: 'save.force', data: { source: { tokenId: remorhaz, actionId: 'swallow' }, targetTokenIds: [t.hero], visibility: 'public' } });
    t.fight(t.hero, remorhaz);
    t.next();
    const digestion = t.last('trait_damage');
    if (!digestion) throw new Error('Missing digestion roll');
    const d6 = { sides: 6, count: 3, total: 6, results: Array.from({ length: 3 }, () => ({ face: 2, status: 'kept' })) };
    expect(digestion).toMatchObject({ group: { type: 'acid', total: 6, diceTerms: [d6] },
      more: [{ type: 'fire', total: 6, diceTerms: [d6] }], results: [{ total: 12 }] });
    const viewer = { playerId: ANA.playerId, role: 'player' } as const;
    const project = (entry: typeof digestion, precise: (id: string) => boolean) =>
      redactEntry(entry, viewer, t.session.state.tokens, precise);
    expect(project(digestion, () => true)).toEqual(digestion);
    const concealed = project(digestion, id => id !== remorhaz);
    expect(concealed).toMatchObject({ group: { rolls: digestion.group.rolls }, results: digestion.results });
    expect(concealed).not.toHaveProperty('group.diceTerms');
    expect(concealed).not.toHaveProperty('more.0.diceTerms');
    expect(project({ ...digestion, visibility: 'gm', authorId: GM.playerId }, () => true)).toMatchObject({ kind: 'hidden_roll' });

    const f = table();
    const frog = f.place('Sapo', 'giant_frog', 11, 10);
    const goblin = f.place('Goblin', 'goblin_warrior', 12, 10, 'small');
    expect(reason(f.act(frog, 'swallow', goblin))).toBe('Goblin não está Agarrado por Sapo');
    f.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId: goblin }, condition: 'grappled' } });
    f.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId: f.hero }, condition: 'grappled' } });
    expect(applied(f.act(frog, 'swallow', f.hero))).toBe(true);
    expect(f.last('monster_action')?.notes).toContain('Grande demais para ser engolido');
    expect(applied(f.act(frog, 'swallow', goblin))).toBe(true);
    expect(f.active(goblin).map((c) => c.condition)).toEqual(['blinded', 'restrained']);
    f.fight(frog, goblin);
    f.next();
    expect(f.last('trait_damage')).toMatchObject({ traitName: 'Swallow', group: { dice: '2d4', type: 'acid' }, results: [{ targetTokenId: goblin }] });
  });
});
