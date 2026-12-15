import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, type EffectInput } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import humanSorcerer from '../../../packages/rules-engine/tests/fixtures/human-sorcerer-3.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Metamagic e os Pontos de Feitiçaria (nota 0109): as opções ao conjurar, o
 * Careful e o Heightened na salvaguarda, o Font of Magic no painel de
 * espaços, o Sorcerous Restoration no descanso curto, o Sorcery Incarnate e o
 * Arcane Apotheosis. Feiticeira 3 de referência (Quickened e Twinned, 3
 * pontos, CAR +3), com o resto dado por ajustes do mestre.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

/** Os efeitos de uma característica do compêndio, por id. */
function featureEffects(id: string): EffectInput[] {
  const found: EffectInput[] = [];
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o !== null && typeof o === 'object') {
      const record = o as Record<string, unknown>;
      if (record.id === id && typeof record.description === 'string' && Array.isArray(record.effects)) found.push(...(record.effects as EffectInput[]));
      Object.values(record).forEach(walk);
    }
  };
  walk(compendium.classes);
  return found.slice(0, featureCount(id));
}
/** As opções de Metamagic se repetem nas escolhas dos níveis 2, 10 e 17: uma cópia basta. */
const featureCount = (id: string): number => (id.endsWith('_spell') ? 1 : 10);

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
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 300, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const tokenId = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const cast = (spellId: string, level: number, metamagic?: Extract<Intent, { kind: 'spell.cast' }>['data']['metamagic']) =>
    session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: id, spellId, using: { slot: { level } }, ...(metamagic ? { metamagic } : {}) } });
  const points = () => character().resourcesSpent.sorcery_points ?? 0;
  const use = (featureId: string) => session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId: id, featureId } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, tokenId, character, last, cast, points, use, valid };
}

describe('HostSession: Metamagic and Sorcery Points (note 0109)', () => {
  it('Twinned Spell: one more ray at one level higher, spending a point; one option per spell', () => {
    const t = table();
    expect(applied(t.cast('scorching_ray', 2, { options: ['twinned'] }))).toBe(true);
    const entry = t.last('spell_cast');
    expect(entry?.metamagic).toEqual(['twinned']);
    expect(entry?.effect?.parts[0]).toMatchObject({ kind: 'attack', count: 4 });
    expect(entry?.notes).toEqual(expect.arrayContaining(['Metamagic: Twinned Spell (1)', 'Twinned Spell: conjurada como de 3º círculo', 'Sorcery Points: 2/3']));
    expect(t.points()).toBe(1);
    expect(reason(t.cast('magic_missile', 1, { options: ['quickened', 'twinned'] }))).toBe('Só uma opção de Metamagic por magia');
    expect(reason(t.cast('shield', 1, { options: ['quickened'] }))).toBe('Quickened Spell: o tempo de conjuração de Shield não é uma ação');
    // Uma recusa não gasta o espaço.
    expect(t.character().spellSlotsSpent.byLevel).toEqual({ '2': 1 });
    expect(t.valid()).toBe(true);
  });

  it('Careful and Heightened Spell in the save; Transmuted changes the damage type', () => {
    const t = table([...featureEffects('careful_spell'), ...featureEffects('heightened_spell'), ...featureEffects('transmuted_spell')]);
    expect(applied(t.cast('burning_hands', 1, { options: ['careful'] }))).toBe(true);
    const careful = t.last('spell_cast');
    const save = (entryId: string, extra: Record<string, unknown>) =>
      t.session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds: [t.tokenId('Ogre'), t.tokenId('Goblin')], ...extra } });
    expect(reason(save(careful?.id ?? '', { heightened: t.tokenId('Ogre') }))).toBe('Burning Hands não foi conjurada com Heightened Spell');
    t.queue.push(3, 3, 3, 1, 1);
    expect(applied(save(careful?.id ?? '', { careful: [t.tokenId('Goblin')] }))).toBe(true);
    const roll = t.last('save_roll');
    const goblin = roll?.results.find((r) => r.targetName === 'Goblin');
    expect(goblin?.success).toBe(true);
    expect(goblin?.notes).toContain('Careful Spell: sucesso automático, sem dano');
    expect(goblin?.damage).toBeUndefined();
    expect(roll?.results.find((r) => r.targetName === 'Ogre')?.damage?.total).toBe(9);

    // Heightened: Desvantagem num alvo (2 pontos).
    expect(applied(t.cast('burning_hands', 1, { options: ['heightened'] }))).toBe(true);
    const heightened = t.last('spell_cast');
    t.queue.push(3, 3, 3, 15, 1, 10);
    expect(applied(save(heightened?.id ?? '', { heightened: t.tokenId('Ogre') }))).toBe(true);
    const ogre = t.last('save_roll')?.results.find((r) => r.targetName === 'Ogre');
    expect(ogre?.mode).toBe('disadvantage');
    expect(ogre?.disadvantage).toContain('Heightened Spell');
    expect(t.points()).toBe(3);

    // Transmuted: sem pontos, recusado; depois do descanso longo, o fogo vira frio.
    expect(reason(t.cast('burning_hands', 1, { options: ['transmuted'], damageType: 'cold' }))).toBe('Metamagic: precisa de 1 ponto(s) e restam 0');
    t.session.handle(GM.playerId, { kind: 'resource.restore', data: { characterId: t.id, resourceId: 'sorcery_points', amount: 3 } });
    expect(applied(t.cast('burning_hands', 1, { options: ['transmuted'], damageType: 'cold' }))).toBe(true);
    expect(t.last('spell_cast')?.effect?.parts[0]).toMatchObject({ damage: [{ type: 'cold' }] });
    expect(t.valid()).toBe(true);
  });

  it('Extended Spell: Advantage on the saves to keep the Concentration', () => {
    const t = table(featureEffects('extended_spell'));
    expect(applied(t.cast('bless', 1, { options: ['extended'] }))).toBe(true);
    expect(t.character().concentration).toMatchObject({ spellId: 'bless', name: 'Bless', advantage: true, castingId: expect.any(String) as unknown });
    expect(t.last('spell_cast')?.notes).toEqual(expect.arrayContaining(['Extended Spell: dura 2 minuto(s)', 'Extended Spell: Vantagem nas salvaguardas para manter a Concentração']));
    t.queue.push(2, 15);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'damage', amount: 4 } } });
    expect(t.last('concentration_save')).toMatchObject({ mode: 'advantage', success: true });
    expect(t.last('concentration_save')?.notes).toContain('Extended Spell: Vantagem');
    expect(t.valid()).toBe(true);
  });

  it('Font of Magic: a slot becomes points; points create a slot that a Long Rest takes away', () => {
    const t = table();
    expect(reason(t.session.handle(ANA.playerId, { kind: 'spell_slot.convert', data: { characterId: t.id, slot: { level: 1 } } }))).toBe('Font of Magic: Sorcery Points já no máximo');
    expect(reason(t.session.handle(ANA.playerId, { kind: 'spell_slot.create', data: { characterId: t.id, level: 3 } }))).toBe('Font of Magic: ainda não cria espaço de 3º círculo');
    // Um espaço de 2º círculo criado com 3 pontos.
    expect(applied(t.session.handle(ANA.playerId, { kind: 'spell_slot.create', data: { characterId: t.id, level: 2 } }))).toBe(true);
    expect(t.last('spell_slot')).toMatchObject({ event: 'created', slot: { level: 2 }, available: 3, total: 3, points: { amount: 3, resource: 'Sorcery Points', left: 0 } });
    expect(t.character().spellSlotsSpent.created).toEqual({ '2': 1 });
    expect(reason(t.session.handle(ANA.playerId, { kind: 'spell_slot.create', data: { characterId: t.id, level: 1 } }))).toBe('Font of Magic: o espaço de 1º círculo custa 2 e restam 0');
    // Um espaço de 2º círculo vira 2 pontos.
    expect(applied(t.session.handle(ANA.playerId, { kind: 'spell_slot.convert', data: { characterId: t.id, slot: { level: 2 } } }))).toBe(true);
    expect(t.last('spell_slot')).toMatchObject({ event: 'converted', available: 2, total: 3, points: { amount: 2, left: 2 } });
    expect(t.points()).toBe(1);
    // O descanso longo tira o espaço criado e devolve tudo.
    t.session.handle(GM.playerId, { kind: 'rest.start', data: { kind: 'long', characterIds: [t.id] } });
    t.session.handle(GM.playerId, { kind: 'rest.finish', data: {} });
    expect(t.character().spellSlotsSpent).toEqual({ byLevel: {}, pact: 0 });
    expect(t.points()).toBe(0);
    expect(t.valid()).toBe(true);
  });

  it('Sorcerous Restoration: only during a Short Rest, half the level, once per Long Rest', () => {
    const t = table(featureEffects('sorcerous_restoration'));
    t.session.handle(ANA.playerId, { kind: 'resource.spend', data: { characterId: t.id, resourceId: 'sorcery_points', amount: 3 } });
    expect(reason(t.use('sorcerous_restoration'))).toBe('Sorcerous Restoration: só durante um descanso curto');
    t.session.handle(GM.playerId, { kind: 'rest.start', data: { kind: 'short', characterIds: [t.id] } });
    expect(applied(t.use('sorcerous_restoration'))).toBe(true);
    expect(t.points()).toBe(2);
    expect(t.character().resourcesSpent.sorcerous_restoration).toBe(1);
    expect(reason(t.use('sorcerous_restoration'))).toMatch(/^Sorcerous Restoration: restam 0/);
    expect(t.valid()).toBe(true);
  });

  it('Sorcery Incarnate: Innate Sorcery for 2 points without uses, and two options while it is active', () => {
    const t = table(featureEffects('sorcery_incarnate'));
    t.session.handle(ANA.playerId, { kind: 'resource.spend', data: { characterId: t.id, resourceId: 'innate_sorcery', amount: 2 } });
    expect(applied(t.use('innate_sorcery'))).toBe(true);
    expect(t.points()).toBe(2);
    expect(t.last('feature_used')?.notes).toContain('Sorcery Points: 1/3');
    // Com o estado ativo, duas opções (3 pontos, devolvidos pelo mestre).
    t.session.handle(GM.playerId, { kind: 'resource.restore', data: { characterId: t.id, resourceId: 'sorcery_points', amount: 2 } });
    expect(applied(t.cast('magic_missile', 1, { options: ['quickened', 'twinned'] }))).toBe(true);
    expect(reason(t.cast('magic_missile', 1, { options: ['twinned'] }))).toBe('Metamagic: precisa de 1 ponto(s) e restam 0');
    expect(t.valid()).toBe(true);
  });

  it('Arcane Apotheosis: one option without cost on each of your turns while Innate Sorcery is active', () => {
    const t = table(featureEffects('arcane_apotheosis'));
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.tokenId('Seraphine'), t.tokenId('Ogre')] } });
    for (let i = 0; i < 2 && t.session.state.combat?.combatants[t.session.state.combat.turn]?.tokenId !== t.tokenId('Seraphine'); i++) t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    // Sem o Innate Sorcery ativo: paga.
    expect(applied(t.cast('magic_missile', 1, { options: ['twinned'] }))).toBe(true);
    expect(t.points()).toBe(1);
    expect(applied(t.use('innate_sorcery'))).toBe(true);
    expect(applied(t.cast('magic_missile', 1, { options: ['quickened'] }))).toBe(true);
    expect(t.points()).toBe(1);
    // O ajuste do mestre dá o nome ("Teste"); no compêndio, é o da característica.
    expect(t.last('spell_cast')?.notes).toContain('Teste: Quickened Spell sem custo');
    // A segunda no mesmo turno paga.
    expect(applied(t.cast('magic_missile', 1, { options: ['twinned'] }))).toBe(true);
    expect(t.points()).toBe(2);
    expect(t.valid()).toBe(true);
  });
});
