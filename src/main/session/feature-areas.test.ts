import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, type EffectInput } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import paladin from '../../../packages/rules-engine/tests/fixtures/dragonborn-paladin-6.json';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import sorcerer from '../../../packages/rules-engine/tests/fixtures/human-sorcerer-3.json';
import druid from '../../../packages/rules-engine/tests/fixtures/wood-elf-druid-3.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * As áreas das características (nota 0113): as auras do paladino nos
 * aliados pela distância (Aura of Protection, Aura Expansion, Aura of
 * Devotion), o Holy Nimbus, o Sculpt Spells, o Land's Aid e o Nature's
 * Sanctuary. Uma célula = 5 ft = 100 unidades.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

function featureEffects(id: string): EffectInput[] {
  let found: EffectInput[] | undefined;
  const walk = (o: unknown): void => {
    if (found) return;
    if (Array.isArray(o)) o.forEach(walk);
    else if (o !== null && typeof o === 'object') {
      const record = o as Record<string, unknown>;
      if (record.id === id && typeof record.description === 'string' && Array.isArray(record.effects)) found = record.effects as EffectInput[];
      else Object.values(record).forEach(walk);
    }
  };
  walk([...compendium.classes, ...compendium.subclasses]);
  if (!found) throw new Error(id);
  return found;
}

type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };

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
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 30, height: 30 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  /** Um personagem de referência com um token na célula `x`. */
  const hero = (name: string, fixture: Fixture, x: number, effects: EffectInput[] = []): string => {
    session.handle(ANA.playerId, { kind: 'character.create', data: { name } });
    const id = Object.values(session.state.characters).find((c) => c.name === name)?.id ?? '';
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
    if (effects.length > 0) session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Teste', effects: effects as never } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: x * 100, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
    return id;
  };
  const monster = (name: string, monsterId: string, x: number, ownerIds: string[] = []) =>
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: x * 100, y: 0 }, size: 'medium', monsterId, ownerIds } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  const move = (name: string, x: number) => session.handle(GM.playerId, { kind: 'token.move', data: { tokenId: token(name), to: { x: x * 100, y: 0 } } });
  const character = (id: string): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const sheetOf = (id: string) => session.deps.characterSheet(character(id));
  const use = (characterId: string, featureId: string, extra: Partial<Extract<Intent, { kind: 'feature.use' }>['data']> = {}) =>
    session.handle(ANA.playerId, { kind: 'feature.use', data: { characterId, featureId, ...extra } });
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, mapId, hero, monster, token, move, character, sheetOf, use, last, valid };
}

describe('HostSession: the paladin auras on the allies (note 0113)', () => {
  it('Aura of Protection: +CHA to the saves of allies within 10 ft, not while the paladin is Incapacitated; Aura Expansion makes it 30 ft', () => {
    const t = table();
    const pal = t.hero('Paladina', paladin as Fixture, 0);
    const ally = t.hero('Aliada', sorcerer as Fixture, 2);
    const cha = t.sheetOf(pal)?.abilities.cha.modifier ?? 0;
    const base = characterSheet(t.character(ally), compendium).sheet?.saves.dex.total ?? 0;
    expect(cha).toBeGreaterThan(0);
    expect(t.sheetOf(ally)?.saves.dex.total).toBe(base + cha);
    // A 25 ft, fora; com o Aura Expansion, dentro.
    t.move('Aliada', 5);
    expect(t.sheetOf(ally)?.saves.dex.total).toBe(base);
    t.session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: pal, name: 'Expansão', effects: featureEffects('aura_expansion') as never } });
    expect(t.sheetOf(ally)?.saves.dex.total).toBe(base + cha);
    // Incapacitada, a aura não vale.
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: pal }, condition: 'incapacitated' } });
    expect(t.sheetOf(ally)?.saves.dex.total).toBe(base);
  });

  it('Aura of Devotion: immunity to Charmed for allies in the aura; a monster on the players side gets the save bonus', () => {
    const t = table();
    const pal = t.hero('Paladina', paladin as Fixture, 0, featureEffects('aura_of_devotion'));
    const ally = t.hero('Aliada', sorcerer as Fixture, 1);
    expect(t.sheetOf(ally)?.defenses.conditionImmunities.map((c) => c.condition)).toContain('charmed');
    // O monstro do lado dos jogadores, na aura, ganha o +CAR na salvaguarda que o Host rola.
    t.monster('Lobo', 'wolf', 1, [ANA.playerId]);
    t.queue.push(10);
    t.session.handle(GM.playerId, {
      kind: 'save.force',
      data: { source: { custom: { name: 'Teste', ability: 'wis', dc: 10, damage: [], onSuccess: 'none' } }, targetTokenIds: [t.token('Lobo')], visibility: 'public' },
    });
    const cha = t.sheetOf(pal)?.abilities.cha.modifier ?? 0;
    const wolf = compendium.creatures.find((c) => c.id === 'wolf');
    const wis = wolf ? Math.floor((wolf.abilities.wis - 10) / 2) : 0;
    expect(t.last('save_roll')?.results[0]?.modifier).toBe(wis + cha);
  });

  it('Holy Nimbus: an enemy that starts its turn in the aura takes Radiant damage; the use comes back with a level 5 slot', () => {
    const t = table();
    const pal = t.hero('Paladina', paladin as Fixture, 0, featureEffects('holy_nimbus'));
    t.monster('Ogro', 'ogre', 1);
    expect(applied(t.use(pal, 'holy_nimbus'))).toBe(true);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.token('Paladina'), t.token('Ogro')] } });
    for (let i = 0; i < 3 && t.last('trait_damage') === undefined; i++) t.session.handle(GM.playerId, { kind: 'combat.next', data: {} });
    const sheet = t.sheetOf(pal);
    const amount = (sheet?.abilities.cha.modifier ?? 0) + (sheet?.proficiencyBonus ?? 0);
    expect(t.last('trait_damage')).toMatchObject({ sourceName: 'Paladina', group: { type: 'radiant', total: amount } });
    // Sem espaço de 5º círculo, não recupera.
    expect(reason(t.use(pal, 'holy_nimbus_restore', { slot: { level: 5 } }))).toBeDefined();
  });
});

describe('HostSession: Sculpt Spells (note 0113)', () => {
  it('up to 1 + the spell level creatures succeed and take no damage', () => {
    const t = table();
    const wiz = t.hero('Maga', wizard as Fixture, 0);
    t.hero('Aliada', sorcerer as Fixture, 4);
    t.monster('Ogro', 'ogre', 5);
    t.session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: wiz, spellId: 'fireball', using: { slot: { level: 3 } } } });
    const cast = t.last('spell_cast');
    const effect = (extra: Record<string, unknown>) =>
      t.session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId: cast?.id ?? '', part: 0, targetTokenIds: [t.token('Aliada'), t.token('Ogro')], ...extra } });
    expect(reason(effect({ sculpt: [t.token('Aliada'), t.token('Ogro'), t.token('Maga')] }))).toBe('Sculpt Spells: escolha entre os alvos da salvaguarda');
    t.queue.push(6, 6, 6, 6, 6, 6, 6, 6, 1, 1);
    expect(applied(effect({ sculpt: [t.token('Aliada')] }))).toBe(true);
    const ally = t.last('save_roll')?.results.find((r) => r.targetName === 'Aliada');
    expect(ally).toMatchObject({ success: true });
    expect(ally?.notes).toContain('Sculpt Spells: sucesso automático, sem dano');
    expect(ally?.damage).toBeUndefined();
    expect(t.valid()).toBe(true);
  });
});

describe("HostSession: Land's Aid and Nature's Sanctuary (note 0113)", () => {
  it("Land's Aid: a CON save for the chosen creatures and healing for one creature", () => {
    const t = table();
    const dru = t.hero('Druida', druid as Fixture, 0);
    t.monster('Ogro', 'ogre', 3);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: dru }, change: { kind: 'damage', amount: 10 } } });
    expect(reason(t.use(dru, 'lands_aid', { targetTokenIds: [t.token('Ogro')] }))).toBe("Land's Aid: escolha quem recupera PV");
    t.queue.push(3, 3, 1, 4, 4);
    expect(applied(t.use(dru, 'lands_aid', { targetTokenIds: [t.token('Ogro')], targetTokenId: t.token('Druida') }))).toBe(true);
    expect(t.last('save_roll')).toMatchObject({ ability: 'con', damage: { total: 6 } });
    expect(t.character(dru).hp.damage).toBe(2);
    expect(t.character(dru).resourcesSpent.wild_shape).toBe(1);
  });

  it("Nature's Sanctuary: allies inside the Cube get the Resistance and the half cover reminder", () => {
    const t = table();
    const sanctuary: EffectInput = {
      type: 'feature_use',
      id: 'natures_sanctuary',
      name: "Nature's Sanctuary",
      cost: { resource: 'wild_shape' },
      area: { shape: 'cube', size: 15, origin: 'point' },
      areaAllies: { resistancesFrom: 'adjustment_1', reminder: 'meia cobertura' },
      parts: [{ kind: 'note', text: 'Árvores' }],
    };
    const dru = t.hero('Druida', druid as Fixture, 0, [sanctuary, { type: 'resistance', damageType: 'fire' }]);
    const ally = t.hero('Aliada', sorcerer as Fixture, 6);
    t.monster('Ogro', 'ogre', 12);
    expect(applied(t.use(dru, 'natures_sanctuary'))).toBe(true);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'template.place', data: { mapId: t.mapId, at: { x: 5, y: 0 }, source: { characterId: dru, featureId: 'natures_sanctuary' } } }))).toBe(true);
    const template = Object.values(t.session.state.templates)[0];
    expect(template).toMatchObject({ lasting: true, label: "Nature's Sanctuary" });
    // A aliada dentro do Cubo: o fogo pela metade, com o lembrete no ataque contra ela.
    t.queue.push(1);
    t.session.handle(GM.playerId, {
      kind: 'save.force',
      data: { source: { custom: { name: 'Fogo', ability: 'dex', dc: 40, damage: [{ dice: '10', type: 'fire' }], onSuccess: 'none' } }, targetTokenIds: [t.token('Aliada')], visibility: 'public' },
    });
    expect(t.last('save_roll')?.results[0]?.damage?.total).toBe(5);
    // Fora do Cubo, o dano inteiro.
    t.move('Aliada', 20);
    t.queue.push(1);
    t.session.handle(GM.playerId, {
      kind: 'save.force',
      data: { source: { custom: { name: 'Fogo', ability: 'dex', dc: 40, damage: [{ dice: '10', type: 'fire' }], onSuccess: 'none' } }, targetTokenIds: [t.token('Aliada')], visibility: 'public' },
    });
    expect(t.last('save_roll')?.results[0]?.damage?.total).toBe(10);
    expect(t.character(ally).id).toBe(ally);
    expect(t.valid()).toBe(true);
  });
});
