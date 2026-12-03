import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import druid from '../../../packages/rules-engine/tests/fixtures/wood-elf-druid-3.json';
import { type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Formas dos personagens (nota 0121): o Wild Shape do druida de referência
 * (formas conhecidas: Wolf, Panther, Giant Badger e Riding Horse) e o
 * Shapechange pela entrada da magia.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const BIA = { playerId: randomUUID(), displayName: 'Bia' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);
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
  session.connect(BIA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Lia' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const fixture = druid as Fixture;
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Lia', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 100, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const token = (name: string) => Object.values(session.state.tokens).find((t) => t.name === name);
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const sheet = () => characterSheet(character(), compendium).sheet;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const wildShape = (monsterId: string, keepItems?: boolean, as = ANA.playerId) =>
    session.handle(as, { kind: 'form.start', data: { characterId: id, monsterId, source: { featureId: 'wild_shape' }, ...(keepItems !== undefined ? { keepItems } : {}) } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, mapId, token, character, sheet, last, wildShape, valid };
}

describe('HostSession: Wild Shape (note 0121)', () => {
  it('a known form: the beast block over the sheet, a use, temp HP equal to the druid level', () => {
    const t = table();
    const before = t.sheet();
    expect(before?.knownForms.map((f) => f.name)).toEqual(['Wolf', 'Panther', 'Giant Badger', 'Riding Horse']);
    expect(reason(t.wildShape('brown_bear'))).toBe('Brown Bear não é uma forma conhecida de Lia');
    expect(reason(t.wildShape('wolf', undefined, BIA.playerId))).toBe('Este personagem não é seu');
    expect(applied(t.wildShape('wolf'))).toBe(true);
    expect(t.character().form).toMatchObject({ monsterId: 'wolf', name: 'Wolf', sourceName: 'Wild Shape', keepItems: false, keepMental: true, spells: false });
    expect(t.character().hp.temp).toBe(3);
    expect(t.character().resourcesSpent.wild_shape).toBe(1);
    const sheet = t.sheet();
    expect(sheet?.form).toEqual({ monsterId: 'wolf', name: 'Wolf' });
    // FOR, DES e CON do lobo; INT, SAB e CAR da druida; a CA e o deslocamento do bloco.
    expect(sheet?.abilities.str.total).toBe(14);
    expect(sheet?.abilities.dex.total).toBe(15);
    expect(sheet?.abilities.wis.total).toBe(before?.abilities.wis.total);
    expect(sheet?.ac.total).toBe(12);
    expect(sheet?.speed.walk.total).toBe(40);
    expect(sheet?.attacks).toEqual([]);
    // Percepção do bloco (+5) quando é maior.
    expect(sheet?.skills.perception.total).toBeGreaterThanOrEqual(5);
    expect(t.last('form_changed')).toMatchObject({ event: 'started', formName: 'Wolf', tempHp: 3, notes: ['Os itens se fundem à forma', 'Não pode conjurar magias'] });
    expect(t.valid()).toBe(true);
  });

  it('can not cast; attacks with the beast block through its token', () => {
    const t = table();
    t.wildShape('wolf');
    expect(reason(t.session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: t.id, spellId: 'guidance', using: 'free' } }))).toBe('Lia não pode conjurar na forma de Wolf');
    t.queue.push(15, 3, 3);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.token('Lia')?.id ?? '', actionId: 'bite' }, targetTokenId: t.token('Goblin')?.id ?? '', visibility: 'public' } }))).toBe(true);
    expect(t.last('attack_roll')).toMatchObject({ label: 'Bite', hit: true });
  });

  it('changing form spends another use; leaving restores the sheet and the token size', () => {
    const t = table();
    t.wildShape('wolf');
    expect(applied(t.wildShape('riding_horse'))).toBe(true);
    expect(t.character().resourcesSpent.wild_shape).toBe(2);
    expect(t.token('Lia')?.size).toBe('large');
    expect(t.last('form_changed')).toMatchObject({ event: 'changed', formName: 'Riding Horse' });
    expect(reason(t.wildShape('wolf'))).toBe('Lia não tem usos de Wild Shape');
    expect(applied(t.session.handle(ANA.playerId, { kind: 'form.end', data: { characterId: t.id } }))).toBe(true);
    expect(t.character().form).toBeNull();
    expect(t.token('Lia')?.size).toBe('medium');
    // Os PV temporários do Wild Shape ficam.
    expect(t.character().hp.temp).toBe(3);
    expect(t.sheet()?.form).toBeUndefined();
    expect(reason(t.session.handle(ANA.playerId, { kind: 'form.end', data: { characterId: t.id } }))).toBe('Lia não está em outra forma');
  });

  it('keeping the items: the equipped armor still counts', () => {
    const t = table();
    t.wildShape('giant_badger', true);
    expect(t.character().form?.keepItems).toBe(true);
    expect(t.last('form_changed')?.notes).toContain('Os itens continuam valendo');
    // A resistência do bloco (Veneno) entra nas defesas da ficha.
    expect(t.sheet()?.defenses.resistances.map((r) => r.damageType)).toContain('poison');
  });

  it('ends when the druid becomes Incapacitated', () => {
    const t = table();
    t.wildShape('panther');
    t.session.handle(GM.playerId, { kind: 'condition.add', data: { target: { characterId: t.id }, condition: 'incapacitated' } });
    expect(t.character().form).toBeNull();
    expect(t.last('form_changed')).toMatchObject({ event: 'ended', reason: 'incapacitated' });
  });
});

describe('HostSession: Shapechange (note 0121)', () => {
  it('a form up to the caster level, temp HP of the first form, spells kept, ends with the Concentration', () => {
    const t = table();
    // A conjuração (um mago de 17º nível) entra direto no chat: o druida de referência não tem a magia.
    const entryId = randomUUID();
    const entry: ChatEntry = {
      kind: 'spell_cast',
      id: entryId,
      at: 1763769600000,
      authorId: ANA.playerId,
      characterId: t.id,
      characterName: 'Lia',
      spellName: 'Shapechange',
      level: 9,
      using: 'free',
      castingTime: 'Action',
      range: 'Self',
      duration: 'Concentration, up to 1 hour',
      concentration: true,
      description: 'Shapechange',
      notes: [],
      shape: { spellId: 'shapechange', target: 'self', excludeTypes: ['construct', 'undead'], maxCr: 3, keepMental: true, spells: true },
    };
    t.session.current = { ...t.session.current, chat: [...t.session.current.chat, entry], characters: { ...t.session.current.characters, [t.id]: { ...t.character(), concentration: { spellId: 'shapechange', name: 'Shapechange' } } } };
    const shift = (monsterId: string) => t.session.handle(ANA.playerId, { kind: 'form.start', data: { characterId: t.id, monsterId, source: { entryId } } });
    expect(reason(shift('troll'))).toBe('Troll tem Nível de Desafio acima de 3');
    expect(reason(shift('ghoul'))).toBe('Ghoul é de um tipo excluído');
    expect(applied(shift('brown_bear'))).toBe(true);
    expect(t.character().hp.temp).toBe(compendium.creatures.find((c) => c.id === 'brown_bear')?.hp.average);
    expect(t.character().form).toMatchObject({ spells: true, concentration: 'shapechange', vanishTempHp: true });
    // A segunda forma da mesma conjuração não dá PV temporários de novo.
    expect(applied(shift('wolf'))).toBe(true);
    expect(t.last('form_changed')?.tempHp).toBeUndefined();
    t.session.handle(ANA.playerId, { kind: 'concentration.end', data: { characterId: t.id } });
    expect(t.character().form).toBeNull();
    expect(t.character().hp.temp).toBe(0);
    expect(t.last('form_changed')).toMatchObject({ event: 'ended', reason: 'concentration' });
    expect(t.valid()).toBe(true);
  });
});
