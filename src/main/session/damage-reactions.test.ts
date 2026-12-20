import { randomUUID } from 'node:crypto';
import { type Effect, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import dwarfFighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import { applyPatch, CHAT_WINDOW, type ChatEntry, type DamageProposal, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Reações ao sofrer dano (nota 0088), na proposta de dano antes de o mestre
 * aplicar. Tordek (Guerreiro 5) recebe as reações por ajuste, com os campos
 * que a validação da borda preencheria; o Goblin ataca com a cimitarra
 * (+4, 1d6+2 cortante).
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const BRUNO = { playerId: randomUUID(), displayName: 'Bruno' };
const CARLA = { playerId: randomUUID(), displayName: 'Carla' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

const UNCANNY = { type: 'damage_reaction', id: 'uncanny_dodge', name: 'Uncanny Dodge', trigger: 'attack_hit', reduce: { kind: 'halve' } };
const STONE = [
  { type: 'resource', id: 'giant_ancestry', name: 'Giant Ancestry', max: 1, recharge: 'long_rest' },
  { type: 'damage_reaction', id: 'stones_endurance', name: "Stone's Endurance", trigger: 'damage', reduce: { kind: 'roll', dice: '1d12', bonus: [{ ability: 'con' }] }, resource: 'giant_ancestry' },
];
const HUNTER = { type: 'damage_reaction', id: 'superior_hunters_defense', name: "Superior Hunter's Defense", trigger: 'damage', reduce: { kind: 'resistance' } };
const FIRE_ONLY = { type: 'damage_reaction', id: 'fire_ward', name: 'Fire Ward', trigger: 'attack_hit', reduce: { kind: 'halve' }, damageTypes: ['fire'] };

function table(effects: unknown[]) {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Forte' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 10) },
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
  session.connect(BRUNO);
  session.connect(CARLA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Forte', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(BRUNO.playerId, { kind: 'character.create', data: { name: 'Tordek' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const { character } = dwarfFighter as unknown as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
  session.handle(BRUNO.playerId, { kind: 'character.update', data: { characterId: id, baseScores: character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(character.steps) } });
  session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Reações', effects: effects as Effect[] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Tordek', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [BRUNO.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const char = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const proposals = (): DamageProposal[] => Object.values(session.state.proposals);
  /** O Goblin acerta o Tordek com a cimitarra: d20 18, dano `die` + 2. */
  const hit = (die: number, visibility: 'public' | 'gm' = 'public') => {
    queue.push(18, die);
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: token('Goblin'), actionId: 'scimitar' }, targetTokenId: token('Tordek'), visibility } });
    return proposals().at(-1) as DamageProposal;
  };
  /** Uma explosão contra o Tordek: DES CD 15, 2d6 (6 e 6) do tipo, sem nada no sucesso; o d20 dele é 2 (falha). */
  const blast = (type: 'thunder' | 'fire' = 'thunder') => {
    queue.push(6, 6, 2);
    session.handle(GM.playerId, { kind: 'save.force', data: { source: { custom: { name: 'Explosão', ability: 'dex', dc: 15, damage: [{ dice: '2d6', type }], onSuccess: 'none' } }, targetTokenIds: [token('Tordek')], visibility: 'public' } });
    return proposals().at(-1) as DamageProposal;
  };
  const react = (proposalId: string, reactionId: string, who = BRUNO.playerId, damageType?: 'thunder' | 'fire' | 'slashing') =>
    session.handle(who, { kind: 'damage.react', data: { proposalId, reactionId, ...(damageType ? { damageType } : {}) } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, token, char, last, proposals, hit, blast, react, valid };
}

describe('HostSession: damage reactions (note 0088)', () => {
  it('Uncanny Dodge halves the proposed damage of a hit, once per proposal, and the GM applies the rest', () => {
    const t = table([UNCANNY]);
    const proposal = t.hit(6);
    expect(proposal).toMatchObject({ amount: 8, parts: [{ type: 'slashing', amount: 8, resisted: false, vulnerable: false }] });
    expect(applied(t.react(proposal.id, 'uncanny_dodge'))).toBe(true);
    expect(t.session.state.proposals[proposal.id]).toMatchObject({ amount: 4, reaction: { characterId: t.id, name: 'Uncanny Dodge' } });
    expect(t.last('damage_reaction')).toMatchObject({ proposalId: proposal.id, characterName: 'Tordek', reactionName: 'Uncanny Dodge', before: 8, after: 4 });
    expect(reason(t.react(proposal.id, 'uncanny_dodge'))).toBe('Esta proposta já teve uma reação (Uncanny Dodge)');
    t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: proposal.id } });
    expect(t.char().hp.damage).toBe(4);
    expect(t.valid()).toBe(true);
  });

  it('attack reactions need a hit; type limits and missing reactions are refused', () => {
    const t = table([UNCANNY, FIRE_ONLY]);
    expect(reason(t.react(t.blast().id, 'uncanny_dodge'))).toBe('Uncanny Dodge só vale no dano de um ataque que acertou');
    const proposal = t.hit(4);
    expect(reason(t.react(proposal.id, 'fire_ward'))).toBe('Fire Ward só vale contra dano Fogo');
    expect(reason(t.react(proposal.id, 'deflect_attacks'))).toBe('Esta reação não está na ficha');
    expect(reason(t.react(proposal.id, 'uncanny_dodge', BRUNO.playerId, 'slashing'))).toBe('Uncanny Dodge não escolhe tipo de dano');
  });

  it("Stone's Endurance reduces any damage by 1d12 + CON and spends a Giant Ancestry use", () => {
    const t = table(STONE);
    const proposal = t.blast();
    // 12 de Trovão; 1d12 = 5, CON +3: 12 − 8 = 4.
    t.queue.push(5);
    expect(applied(t.react(proposal.id, 'stones_endurance'))).toBe(true);
    expect(t.session.state.proposals[proposal.id]?.amount).toBe(4);
    expect(t.last('damage_reaction')).toMatchObject({ before: 12, after: 4, roll: { dice: '1d12', values: [5], total: 5, diceTerms: [{ sides: 12, count: 1, total: 5 }] } });
    expect(t.char().resourcesSpent['giant_ancestry']).toBe(1);
    expect(reason(t.react(t.blast().id, 'stones_endurance'))).toBe("Stone's Endurance: sem usos de Giant Ancestry");
  });

  it('only the owner of the target character or the GM reacts, and not while Incapacitated', () => {
    const t = table([UNCANNY]);
    const proposal = t.hit(6);
    expect(t.react(proposal.id, 'uncanny_dodge', CARLA.playerId).result.status).toBe('rejected');
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: t.id }, condition: 'stunned' } });
    expect(reason(t.react(proposal.id, 'uncanny_dodge'))).toBe('Tordek está Incapacitado: sem Reação');
    t.session.handle(GM.playerId, { kind: 'condition.remove', data: { target: { characterId: t.id }, condition: 'stunned' } });
    expect(applied(t.react(proposal.id, 'uncanny_dodge', GM.playerId))).toBe(true);
  });

  it('in combat, one Reaction until the start of the next turn of the character', () => {
    const t = table([UNCANNY]);
    // Iniciativa: Tordek 20, Goblin 2 — o Tordek começa.
    t.queue.push(20, 2);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Tordek'), t.token('Goblin')] } });
    expect(t.session.state.combat?.combatants[0]?.tokenId).toBe(t.token('Tordek'));
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(applied(t.react(t.hit(6).id, 'uncanny_dodge'))).toBe(true);
    expect(t.session.state.combat?.usedReactions).toEqual([{ characterId: t.id, round: 1 }]);
    expect(reason(t.react(t.hit(6).id, 'uncanny_dodge'))).toBe('Tordek já usou a Reação: ela volta no início do próximo turno');
    // A vez do Tordek de novo: a Reação volta.
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.session.state.combat?.usedReactions).toEqual([]);
    expect(applied(t.react(t.hit(6).id, 'uncanny_dodge'))).toBe(true);
    expect(t.valid()).toBe(true);
  });

  it('outside combat there is no limit, only a warning', () => {
    const t = table([UNCANNY]);
    t.react(t.hit(6).id, 'uncanny_dodge');
    expect(t.last('damage_reaction')?.notes).toContain('Fora do combate: confiram se a Reação já foi usada nesta rodada');
    expect(applied(t.react(t.hit(6).id, 'uncanny_dodge'))).toBe(true);
  });

  it("Superior Hunter's Defense: Resistance to the type, and in combat to that type until the end of the turn", () => {
    const t = table([HUNTER]);
    t.queue.push(2, 20);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Tordek'), t.token('Goblin')] } });
    const first = t.blast();
    expect(applied(t.react(first.id, 'superior_hunters_defense'))).toBe(true);
    expect(t.session.state.proposals[first.id]?.amount).toBe(6);
    expect(t.last('damage_reaction')).toMatchObject({ damageType: 'thunder', before: 12, after: 6 });
    expect(t.session.state.combat?.effects).toMatchObject([{ kind: 'resistance', damageType: 'thunder', targetTokenId: t.token('Tordek') }]);
    expect(t.last('timed_effect')).toMatchObject({ event: 'started', effect: 'resistance', damageType: 'thunder' });
    // Outro Trovão no mesmo turno já vem pela metade; Fogo, não.
    expect(t.blast().amount).toBe(6);
    expect(t.blast('fire').amount).toBe(12);
    // O turno acaba: a Resistência sai.
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(t.session.state.combat?.effects).toEqual([]);
    expect(t.blast().amount).toBe(12);
    expect(t.valid()).toBe(true);
  });

  it('with several damage types, the Resistance asks for the type', () => {
    const t = table([HUNTER]);
    // 1d6 de Fogo (6), 1d6 de Trovão (6) e o d20 dele (3, falha).
    t.queue.push(6, 6, 3);
    t.session.handle(GM.playerId, {
      kind: 'save.force',
      data: { source: { custom: { name: 'Bafo', ability: 'dex', dc: 15, damage: [{ dice: '1d6', type: 'fire' }, { dice: '1d6', type: 'thunder' }], onSuccess: 'none' } }, targetTokenIds: [t.token('Tordek')], visibility: 'public' },
    });
    const proposal = t.proposals().at(-1) as DamageProposal;
    expect(proposal.amount).toBe(12);
    expect(reason(t.react(proposal.id, 'superior_hunters_defense'))).toBe('Escolha o tipo de dano da Resistência');
    expect(applied(t.react(proposal.id, 'superior_hunters_defense', BRUNO.playerId, 'fire'))).toBe(true);
    // Fogo 6 → 3; Trovão fica 6.
    expect(t.session.state.proposals[proposal.id]?.amount).toBe(9);
  });

  it('withdraws proposals from observers when the target is obscured, not from its owner', () => {
    const t = table([UNCANNY]);
    const shown = t.hit(6);
    const secret = t.hit(6, 'gm');
    const mapId = t.session.state.activeMapId;
    if (!mapId) throw new Error('Expected active map');

    // Reconnecting still uses the source roll even after it leaves the chat window.
    for (let index = 0; index < CHAT_WINDOW; index++) {
      expect(applied(t.session.handle(GM.playerId, { kind: 'chat.message', data: { text: 'Continua' } }))).toBe(true);
    }
    const before = t.session.snapshotFor(CARLA.playerId).state;
    expect(before.chat.some((entry) => entry.id === shown.entryId)).toBe(false);
    expect(before.proposals).toEqual({ [shown.id]: shown });

    const cover = t.session.handle(GM.playerId, { kind: 'fog.manual.paint', data: { mapId, mode: 'cover', cells: [{ x: 0, y: 0 }] } });
    if (!cover.change) throw new Error('Expected fog patch');
    const covered = applyPatch(before, t.session.patchFor(cover.change, CARLA.playerId).ops);
    expect(covered.proposals).toEqual({});
    expect(covered.proposals).toEqual(t.session.snapshotFor(CARLA.playerId).state.proposals);
    expect(t.session.snapshotFor(BRUNO.playerId).state.proposals).toEqual({ [shown.id]: shown });
    expect(t.session.snapshotFor(GM.playerId).state.proposals).toEqual({ [shown.id]: shown, [secret.id]: secret });

    const reveal = t.session.handle(GM.playerId, { kind: 'fog.manual.paint', data: { mapId, mode: 'reveal', cells: [{ x: 0, y: 0 }] } });
    if (!reveal.change) throw new Error('Expected fog patch');
    const revealed = applyPatch(covered, t.session.patchFor(reveal.change, CARLA.playerId).ops);
    expect(revealed.proposals).toEqual({ [shown.id]: shown });
    expect(revealed.proposals).toEqual(t.session.snapshotFor(CARLA.playerId).state.proposals);
  });

  it('players see the proposals whose roll they see; the secret ones only the GM (notes 0088 and 0090)', () => {
    const t = table([UNCANNY]);
    const shown = t.hit(6);
    const secret = t.hit(6, 'gm');
    expect(Object.keys(t.session.viewFor(BRUNO.playerId).proposals)).toEqual([shown.id]);
    expect(Object.keys(t.session.viewFor(CARLA.playerId).proposals)).toEqual([shown.id]);
    expect(Object.keys(t.session.snapshotFor(BRUNO.playerId).state.proposals)).toEqual([shown.id]);
    expect(Object.keys(t.session.viewFor(GM.playerId).proposals)).toEqual([shown.id, secret.id]);
    // O patch da reação chega ao dono; o da aplicação da secreta, não.
    const reacted = t.react(shown.id, 'uncanny_dodge');
    expect(reacted.change && t.session.patchFor(reacted.change, BRUNO.playerId).ops.some((op) => op.path === `/proposals/${shown.id}`)).toBe(true);
    expect(reacted.change && t.session.patchFor(reacted.change, CARLA.playerId).ops.some((op) => op.path === `/proposals/${shown.id}`)).toBe(true);
    const hidden = t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: secret.id } });
    expect(hidden.change && t.session.patchFor(hidden.change, BRUNO.playerId).ops.some((op) => op.path.startsWith('/proposals/'))).toBe(false);
    const removed = t.session.handle(GM.playerId, { kind: 'damage.apply', data: { proposalId: shown.id } });
    expect(removed.change && t.session.patchFor(removed.change, BRUNO.playerId).ops).toContainEqual({ op: 'remove', path: `/proposals/${shown.id}` });
  });
});
