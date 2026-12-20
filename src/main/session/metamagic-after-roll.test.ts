import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, type EffectInput } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import humanSorcerer from '../../../packages/rules-engine/tests/fixtures/human-sorcerer-3.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Metamagic depois da rolagem e o Overchannel (nota 0110): Seeking Spell no
 * ataque que errou, Empowered Spell nos dados do dano (ataque, salvaguarda e
 * dano direto) e o dano máximo do Overchannel no turno em que conjura, com o
 * dano em quem conjura do segundo uso em diante. Feiticeira 3 de referência
 * (3 pontos, CAR +3), com as opções e o Overchannel dados por ajustes do mestre.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

/** Os efeitos de uma opção de Metamagic do compêndio (uma cópia; elas se repetem nos níveis 2, 10 e 17). */
function optionEffects(id: string): EffectInput[] {
  for (const c of compendium.classes)
    for (const l of c.levels)
      for (const g of l.grants) {
        if (g.kind !== 'choice' || g.options.pick !== 'option') continue;
        const option = g.options.options.find((o) => o.id === id);
        const grant = option?.grants[0];
        if (grant?.kind === 'feature') return grant.feature.effects;
      }
  throw new Error(id);
}

/** O Overchannel do Evocador, mas valendo nas magias de feiticeiro (para a feiticeira de referência). */
const OVERCHANNEL: EffectInput = { type: 'overchannel', spell: { classId: 'sorcerer' }, maxSlotLevel: 5, backlash: { die: 12, damageType: 'necrotic' } };

type Steps = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

function table(effects: EffectInput[] = []) {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Arena' }, GM, {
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
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Arena', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Seraphine' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const fixture = humanSorcerer as unknown as Steps;
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  if (effects.length > 0) session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Teste', effects: effects as never } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Seraphine', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Ogre', position: { x: 100, y: 0 }, size: 'large', monsterId: 'ogre' } });
  const tokenId = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const cast = (spellId: string, using: Extract<Intent, { kind: 'spell.cast' }>['data']['using'], extra: Partial<Extract<Intent, { kind: 'spell.cast' }>['data']> = {}) =>
    session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: id, spellId, using, ...extra } });
  const effect = (targetTokenIds: string[]) => session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId: last('spell_cast')?.id ?? '', part: 0, targetTokenIds } });
  const meta = (data: Extract<Intent, { kind: 'spell.metamagic' }>['data'], who = ANA.playerId) => session.handle(who, { kind: 'spell.metamagic', data });
  const points = () => character().resourcesSpent.sorcery_points ?? 0;
  const proposal = (entryId: string | undefined) => Object.values(session.state.proposals).filter((p) => p.entryId === entryId);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, tokenId, character, last, cast, effect, meta, points, proposal, valid };
}

describe('HostSession: Seeking Spell (note 0110)', () => {
  it('rerolls the d20 of a spell attack that missed; a hit brings the damage proposal', () => {
    const t = table(optionEffects('seeking_spell'));
    expect(applied(t.cast('fire_bolt', 'free'))).toBe(true);
    // Fire Bolt +5 contra a CA 11 do Ogre: 2 + 5 = 7, erra.
    t.queue.push(2);
    expect(applied(t.effect([t.tokenId('Ogre')]))).toBe(true);
    const miss = t.last('attack_roll');
    expect(miss?.hit).toBe(false);
    // Só o dono do personagem (ou o mestre); só no ataque que errou.
    const intruder = { playerId: randomUUID(), displayName: 'Bia' };
    t.session.connect(intruder);
    expect(applied(t.meta({ entryId: miss?.id ?? '', option: 'seeking' }, intruder.playerId))).toBe(false);
    t.queue.push(15, 7);
    expect(applied(t.meta({ entryId: miss?.id ?? '', option: 'seeking' }))).toBe(true);
    const again = t.last('attack_roll');
    expect(again).toMatchObject({ rerollOf: miss?.id, natural: 15, total: 20, hit: true, damage: { total: 7 }, diceTerms: [{ sides: 20, count: 1, total: 15 }] });
    expect(again?.notes).toEqual(expect.arrayContaining(['Seeking Spell: d20 de novo (era 2, total 7)', 'Sorcery Points: 2/3']));
    expect(t.proposal(again?.id).map((p) => p.amount)).toEqual([7]);
    expect(t.points()).toBe(1);
    // Uma vez por ataque; a rolagem nova é a que vale.
    expect(reason(t.meta({ entryId: miss?.id ?? '', option: 'seeking' }))).toBe('Este ataque já foi rolado de novo');
    expect(reason(t.meta({ entryId: again?.id ?? '', option: 'seeking' }))).toBe('Esta já é a rolagem nova do Seeking Spell: vale ela');
    expect(t.valid()).toBe(true);
  });

  it('refuses a hit, an unknown option and a roll without points', () => {
    const t = table(optionEffects('seeking_spell'));
    t.cast('fire_bolt', 'free');
    t.queue.push(18, 4);
    t.effect([t.tokenId('Ogre')]);
    const hit = t.last('attack_roll');
    expect(reason(t.meta({ entryId: hit?.id ?? '', option: 'seeking' }))).toBe('Seeking Spell: só depois de um ataque que errou');
    expect(reason(t.meta({ entryId: hit?.id ?? '', option: 'empowered', dice: [{ group: 0, die: 0 }] }))).toBe('Você não conhece essa opção de Metamagic (empowered)');
    t.session.handle(ANA.playerId, { kind: 'resource.spend', data: { characterId: t.id, resourceId: 'sorcery_points', amount: 3 } });
    t.cast('fire_bolt', 'free');
    t.queue.push(2);
    t.effect([t.tokenId('Ogre')]);
    expect(reason(t.meta({ entryId: t.last('attack_roll')?.id ?? '', option: 'seeking' }))).toBe('Seeking Spell: precisa de 1 ponto(s) e restam 0');
  });
});

describe('HostSession: Empowered Spell (note 0110)', () => {
  it('rerolls the chosen dice of a save, up to the Charisma modifier, and replaces the proposal', () => {
    const t = table(optionEffects('empowered_spell'));
    expect(applied(t.cast('burning_hands', { slot: { level: 1 } }))).toBe(true);
    // 3d6: 1, 1, 6; o Ogre falha (d20 2).
    t.queue.push(1, 1, 6, 2);
    expect(applied(t.effect([t.tokenId('Ogre')]))).toBe(true);
    const save = t.last('save_roll');
    expect(t.proposal(save?.id).map((p) => p.amount)).toEqual([8]);
    const dice = [
      { group: 0, die: 0 },
      { group: 0, die: 1 },
    ];
    expect(reason(t.meta({ entryId: save?.id ?? '', option: 'empowered', dice: [...dice, { group: 0, die: 2 }, { group: 0, die: 0 }] }))).toBe('Empowered Spell: até 3 dado(s)');
    expect(reason(t.meta({ entryId: save?.id ?? '', option: 'empowered', dice: [{ group: 0, die: 5 }] }))).toBe('Esse dado não está na rolagem');
    t.queue.push(6, 5);
    expect(applied(t.meta({ entryId: save?.id ?? '', option: 'empowered', dice }))).toBe(true);
    expect(t.last('metamagic_roll')).toMatchObject({
      entryOf: save?.id,
      name: 'Empowered Spell',
      diceTerms: [{ sides: 6, count: 2, total: 11, results: [{ face: 6, status: 'kept' }, { face: 5, status: 'kept' }] }],
      rerolled: [
        { group: 0, die: 0, sides: 6, before: 1, after: 6 },
        { group: 0, die: 1, sides: 6, before: 1, after: 5 },
      ],
      targets: [{ name: 'Ogre', before: 8, after: 17 }],
    });
    expect(t.proposal(save?.id).map((p) => p.amount)).toEqual([17]);
    expect(t.points()).toBe(1);
    expect(reason(t.meta({ entryId: save?.id ?? '', option: 'empowered', dice }))).toBe('O dano já foi rolado de novo');
    // Sem proposta pendente, não há o que trocar.
    t.cast('burning_hands', { slot: { level: 1 } });
    t.queue.push(1, 1, 1, 2);
    t.effect([t.tokenId('Ogre')]);
    const other = t.last('save_roll');
    t.session.handle(GM.playerId, { kind: 'damage.dismiss', data: { proposalId: t.proposal(other?.id)[0]?.id ?? '' } });
    expect(reason(t.meta({ entryId: other?.id ?? '', option: 'empowered', dice }))).toBe('O dano já foi aplicado ou descartado');
    expect(t.valid()).toBe(true);
  });

  it('in a spell attack and in one dart of Magic Missile', () => {
    const t = table(optionEffects('empowered_spell'));
    t.cast('fire_bolt', 'free');
    t.queue.push(18, 1);
    t.effect([t.tokenId('Ogre')]);
    const attack = t.last('attack_roll');
    t.queue.push(9);
    expect(applied(t.meta({ entryId: attack?.id ?? '', option: 'empowered', dice: [{ group: 0, die: 0 }] }))).toBe(true);
    expect(t.proposal(attack?.id).map((p) => p.amount)).toEqual([9]);

    t.cast('magic_missile', { slot: { level: 1 } });
    t.queue.push(1, 1, 1);
    t.effect([t.tokenId('Ogre'), t.tokenId('Ogre'), t.tokenId('Ogre')]);
    const darts = t.last('spell_damage');
    expect(t.proposal(darts?.id).map((p) => p.amount)).toEqual([2, 2, 2]);
    t.queue.push(4);
    expect(applied(t.meta({ entryId: darts?.id ?? '', option: 'empowered', dice: [{ result: 1, group: 0, die: 0 }] }))).toBe(true);
    expect(t.proposal(darts?.id).map((p) => p.amount)).toEqual([2, 5, 2]);
    expect(t.last('metamagic_roll')?.rerolled).toEqual([{ result: 1, group: 0, die: 0, sides: 4, before: 1, after: 4 }]);
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: Overchannel (note 0110)', () => {
  it('records fixed faces for each direct projectile without changing damage', () => {
    const t = table([OVERCHANNEL]);
    expect(applied(t.cast('magic_missile', { slot: { level: 1 } }, { overchannel: true }))).toBe(true);
    const ogre = t.tokenId('Ogre');
    expect(applied(t.effect([ogre, ogre, ogre]))).toBe(true);
    expect(t.last('spell_damage')?.results).toMatchObject(Array.from({ length: 3 }, () => ({
      groups: [{ rolls: [{ sides: 4, value: 4, fixed: true }] }], total: 5,
    })));
    expect(t.valid()).toBe(true);
  });
  it('maximum damage; the second use deals Necrotic damage to the caster, ignoring Resistance; a Long Rest resets the count', () => {
    const t = table([OVERCHANNEL, { type: 'resistance', damageType: 'necrotic' }]);
    expect(reason(t.cast('fire_bolt', 'free', { overchannel: true }))).toBe('Teste: só conjurando com um espaço de magia');
    expect(reason(t.cast('shield', { slot: { level: 1 } }, { overchannel: true }))).toBe('Teste: Shield não causa dano');

    expect(applied(t.cast('burning_hands', { slot: { level: 1 } }, { overchannel: true }))).toBe(true);
    const first = t.last('spell_cast');
    expect(first?.overchannel).toEqual({ use: 1 });
    expect(first?.notes).toEqual(expect.arrayContaining(['Teste: dano máximo no turno em que conjura', 'Teste: 1º uso desde o descanso longo']));
    t.queue.push(2);
    expect(applied(t.effect([t.tokenId('Ogre')]))).toBe(true);
    expect(t.last('save_roll')).toMatchObject({
      results: [{ dice: [2] }],
      damage: { total: 18, groups: [{ rolls: Array.from({ length: 3 }, () => ({ sides: 6, value: 6, fixed: true })) }] },
    });

    // Segundo uso: 2d12 por círculo, sem a Resistência a Necrótico.
    t.queue.push(5, 7);
    expect(applied(t.cast('burning_hands', { slot: { level: 1 } }, { overchannel: true }))).toBe(true);
    const second = t.last('spell_cast');
    expect(second?.overchannel).toMatchObject({ use: 2, backlash: { dice: '2d12', type: 'necrotic', total: 12 } });
    expect(t.proposal(second?.id)).toMatchObject([{ targetName: 'Seraphine', amount: 12 }]);

    // O descanso curto guarda a contagem; o longo zera.
    t.session.handle(GM.playerId, { kind: 'rest.start', data: { kind: 'short', characterIds: [t.id] } });
    t.session.handle(GM.playerId, { kind: 'rest.finish', data: {} });
    expect(t.character().resourcesSpent.overchannel).toBe(2);
    t.session.handle(GM.playerId, { kind: 'rest.start', data: { kind: 'long', characterIds: [t.id] } });
    t.session.handle(GM.playerId, { kind: 'rest.finish', data: {} });
    expect(t.character().resourcesSpent.overchannel).toBeUndefined();
    expect(t.valid()).toBe(true);
  });

  it('only on the turn it was cast (a ray rolled again by Seeking Spell on the next turn deals normal damage)', () => {
    const t = table([OVERCHANNEL, ...optionEffects('seeking_spell')]);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.tokenId('Seraphine'), t.tokenId('Ogre')] } });
    for (let i = 0; i < 2 && t.session.state.combat?.combatants[t.session.state.combat.turn]?.tokenId !== t.tokenId('Seraphine'); i++) t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    expect(applied(t.cast('scorching_ray', { slot: { level: 2 } }, { overchannel: true }))).toBe(true);
    // No turno: o primeiro raio acerta com 2d6 no máximo; os outros dois erram.
    t.queue.push(15, 2, 2);
    const ogre = t.tokenId('Ogre');
    expect(applied(t.effect([ogre, ogre, ogre]))).toBe(true);
    const rays = t.session.state.chat.filter((e): e is Extract<ChatEntry, { kind: 'attack_roll' }> => e.kind === 'attack_roll');
    expect(rays[0]).toMatchObject({ hit: true, dice: [15], damage: {
      total: 12, groups: [{ rolls: [{ sides: 6, value: 6, fixed: true }, { sides: 6, value: 6, fixed: true }] }],
    } });
    expect(rays[0]?.notes).toContain('Overchannel: dano máximo');
    // Depois do turno, o raio rolado de novo causa o dano normal.
    t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    t.queue.push(15, 1, 1);
    expect(applied(t.meta({ entryId: rays[1]?.id ?? '', option: 'seeking' }))).toBe(true);
    expect(t.last('attack_roll')).toMatchObject({ rerollOf: rays[1]?.id, hit: true, damage: { total: 2 } });
    expect(t.last('attack_roll')?.notes).toContain('Overchannel: fora do turno em que foi conjurada, dano normal');
    expect(t.last('attack_roll')?.damage?.groups[0]?.rolls).toEqual([{ sides: 6, value: 1 }, { sides: 6, value: 1 }]);
    expect(t.valid()).toBe(true);
  });
});
