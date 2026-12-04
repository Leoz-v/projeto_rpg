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
    session.handle(as, { kind: 'form.start', data: { target: { characterId: id }, monsterId, source: { featureId: 'wild_shape' }, ...(keepItems !== undefined ? { keepItems } : {}) } });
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
    expect(applied(t.session.handle(ANA.playerId, { kind: 'form.end', data: { target: { characterId: t.id } } }))).toBe(true);
    expect(t.character().form).toBeNull();
    expect(t.token('Lia')?.size).toBe('medium');
    // Os PV temporários do Wild Shape ficam.
    expect(t.character().hp.temp).toBe(3);
    expect(t.sheet()?.form).toBeUndefined();
    expect(reason(t.session.handle(ANA.playerId, { kind: 'form.end', data: { target: { characterId: t.id } } }))).toBe('Lia não está em outra forma');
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
      shape: { spellId: 'shapechange', target: 'self', excludeTypes: ['construct', 'undead'], maxCr: 3, keepMental: true, spells: true, reshape: true },
    };
    t.session.current = { ...t.session.current, chat: [...t.session.current.chat, entry], characters: { ...t.session.current.characters, [t.id]: { ...t.character(), concentration: { spellId: 'shapechange', name: 'Shapechange' } } } };
    const shift = (monsterId: string) => t.session.handle(ANA.playerId, { kind: 'form.start', data: { target: { characterId: t.id }, monsterId, source: { entryId } } });
    expect(reason(shift('troll'))).toBe('Troll tem Nível de Desafio acima de 3');
    expect(reason(shift('ghoul'))).toBe('Ghoul é de um tipo excluído');
    expect(applied(shift('brown_bear'))).toBe(true);
    expect(t.character().hp.temp).toBe(compendium.creatures.find((c) => c.id === 'brown_bear')?.hp.average);
    expect(t.character().form).toMatchObject({ spells: true, concentration: { characterId: t.id, spellId: 'shapechange' }, vanishTempHp: true });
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

/** A conjuração entra direto no chat (o druida de referência não tem as magias), com a Concentração de Lia quando a magia pede. */
function cast(t: ReturnType<typeof table>, spellId: string): string {
  const spell = compendium.spells.find((s) => s.id === spellId);
  if (!spell?.shape) throw new Error(spellId);
  const entryId = randomUUID();
  const entry: ChatEntry = {
    kind: 'spell_cast',
    id: entryId,
    at: 1763769600000,
    authorId: ANA.playerId,
    characterId: t.id,
    characterName: 'Lia',
    spellName: spell.name,
    level: spell.level,
    using: 'free',
    castingTime: 'Action',
    range: spell.range,
    duration: spell.duration,
    concentration: spell.concentration,
    description: spell.name,
    notes: [],
    shape: { ...spell.shape, spellId, maxCr: spell.shape.maxCr === 'level' ? 17 : spell.shape.maxCr, ...(spell.shape.save ? { dc: 15 } : {}) },
  };
  const concentration = spell.concentration ? { spellId, name: spell.name } : t.character().concentration;
  t.session.current = { ...t.session.current, chat: [...t.session.current.chat, entry], characters: { ...t.session.current.characters, [t.id]: { ...t.character(), concentration } } };
  return entryId;
}

describe('HostSession: Polymorph, True Polymorph and Animal Shapes (note 0124)', () => {
  const shift = (t: ReturnType<typeof table>, entryId: string, tokenName: string, monsterId: string, options: { willing?: boolean; as?: string } = {}) =>
    t.session.handle(options.as ?? ANA.playerId, { kind: 'form.start', data: { target: { tokenId: t.token(tokenName)?.id ?? '' }, monsterId, source: { entryId }, ...(options.willing !== undefined ? { willing: options.willing } : {}) } });

  it('Polymorph on a monster: the save fails, the beast block over the token, its HP kept, temp HP of the beast', () => {
    const t = table();
    const polymorph = cast(t, 'polymorph');
    expect(reason(shift(t, polymorph, 'Goblin', 'brown_bear'))).toBe('Brown Bear tem Nível de Desafio acima de 1/4');
    expect(reason(shift(t, polymorph, 'Goblin', 'goblin_warrior'))).toBe('Goblin Warrior não é de um tipo permitido');
    expect(reason(shift(t, polymorph, 'Goblin', 'wolf', { as: BIA.playerId }))).toBe('Só quem conjurou escolhe a forma');
    expect(applied(shift(t, polymorph, 'Goblin', 'wolf'))).toBe(true);
    expect(t.last('save_roll')).toMatchObject({ label: 'Polymorph', ability: 'wis', dc: 15, results: [{ success: false }] });
    const goblin = t.token('Goblin');
    expect(goblin?.form).toMatchObject({ monsterId: 'wolf', keepMental: false, spells: false, locked: true, endsWithoutTempHp: true, size: 'small', concentration: { characterId: t.id, spellId: 'polymorph' } });
    expect(goblin?.size).toBe('medium');
    expect(goblin?.hp).toMatchObject({ max: 10, temp: 11 });
    expect(t.last('form_changed')).toMatchObject({ tokenId: goblin?.id, characterName: 'Goblin', event: 'started', formName: 'Wolf', tempHp: 11 });
    // As ações são as do lobo.
    t.queue.push(20, 3, 3);
    expect(applied(t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: goblin?.id ?? '', actionId: 'bite' }, targetTokenId: t.token('Lia')?.id ?? '', visibility: 'public' } }))).toBe(true);
    expect(t.last('attack_roll')).toMatchObject({ label: 'Bite' });
    expect(reason(t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: goblin?.id ?? '', actionId: 'scimitar' }, targetTokenId: t.token('Lia')?.id ?? '', visibility: 'public' } }))).toBe(
      'Ação de ataque não encontrada no bloco do monstro',
    );
    // Um alvo só, e a forma escolhida fica.
    expect(reason(shift(t, polymorph, 'Goblin', 'cat'))).toBe('A forma de Goblin por Polymorph já foi escolhida');
    expect(t.valid()).toBe(true);
  });

  it('Polymorph ends without the temp HP; the remaining damage goes to the HP', () => {
    const t = table();
    shift(t, cast(t, 'polymorph'), 'Goblin', 'wolf');
    const goblin = () => t.token('Goblin');
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: goblin()?.id ?? '' }, change: { kind: 'damage', amount: 13 } } });
    expect(goblin()?.form).toBeNull();
    expect(goblin()?.size).toBe('small');
    expect(goblin()?.hp).toMatchObject({ damage: 2, temp: 0 });
    expect(t.last('form_changed')).toMatchObject({ event: 'ended', reason: 'temp_hp' });
  });

  it('ends with the caster Concentration; the temp HP left vanish; a passed save spends the spell', () => {
    const t = table();
    const polymorph = cast(t, 'polymorph');
    shift(t, polymorph, 'Goblin', 'wolf');
    t.session.handle(ANA.playerId, { kind: 'concentration.end', data: { characterId: t.id } });
    expect(t.token('Goblin')?.form).toBeNull();
    expect(t.token('Goblin')?.hp?.temp).toBe(0);
    expect(t.last('form_changed')).toMatchObject({ reason: 'concentration', notes: ['Os PV temporários da forma somem'] });
    const again = cast(t, 'polymorph');
    t.queue.push(20);
    expect(applied(shift(t, again, 'Goblin', 'wolf'))).toBe(true);
    expect(t.token('Goblin')?.form).toBeNull();
    expect(reason(shift(t, again, 'Goblin', 'cat'))).toBe('Polymorph já foi usada em outro alvo');
  });

  it('only the GM ends a locked form; a monster with Legendary Resistance waits for the GM', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind: 'token.create', data: { mapId: t.mapId, name: 'Dragon', position: { x: 300, y: 0 }, size: 'huge', monsterId: 'adult_red_dragon', ownerIds: [BIA.playerId] } });
    shift(t, cast(t, 'true_polymorph'), 'Dragon', 'giant_toad');
    expect(t.token('Dragon')?.form).toBeNull();
    const pending = Object.values(t.session.state.pendingSaves)[0];
    expect(pending?.form?.monsterId).toBe('giant_toad');
    t.session.handle(GM.playerId, { kind: 'save.resolve', data: { pendingId: pending?.id ?? '', useResistance: false } });
    const dragon = () => t.token('Dragon');
    expect(dragon()?.form).toMatchObject({ monsterId: 'giant_toad', takesType: true, locked: true });
    expect(dragon()?.size).toBe('large');
    const end = (as: string) => t.session.handle(as, { kind: 'form.end', data: { target: { tokenId: dragon()?.id ?? '' } } });
    expect(reason(end(BIA.playerId))).toBe('A forma de Dragon só acaba com o fim de True Polymorph');
    expect(applied(end(GM.playerId))).toBe(true);
    expect(dragon()?.size).toBe('huge');
  });

  it('a willing character: the beast mental scores, no spells; only the GM says a monster accepts', () => {
    const t = table();
    const polymorph = cast(t, 'polymorph');
    expect(reason(shift(t, polymorph, 'Goblin', 'wolf', { willing: true }))).toBe('Só o mestre diz se o monstro aceita a magia');
    expect(applied(shift(t, polymorph, 'Lia', 'wolf', { willing: true }))).toBe(true);
    expect(t.last('save_roll')).toBeUndefined();
    expect(t.character().form).toMatchObject({ monsterId: 'wolf', keepMental: false, keepItems: false });
    expect(t.character().form?.locked).toBeUndefined();
    expect(t.sheet()?.abilities.int.total).toBe(3);
    expect(reason(t.session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: t.id, spellId: 'guidance', using: 'free' } }))).toBe('Lia não pode conjurar na forma de Wolf');
  });

  it('Animal Shapes: several willing targets, the mental scores kept, a new form without new temp HP, the target ends it', () => {
    const t = table();
    const shapes = cast(t, 'animal_shapes');
    expect(applied(shift(t, shapes, 'Goblin', 'wolf'))).toBe(true);
    expect(applied(shift(t, shapes, 'Lia', 'brown_bear'))).toBe(true);
    expect(t.last('save_roll')).toBeUndefined();
    expect(reason(shift(t, shapes, 'Lia', 'giant_toad'))).toBeUndefined();
    expect(t.character().form).toMatchObject({ monsterId: 'giant_toad', keepMental: true });
    expect(t.last('form_changed')?.tempHp).toBeUndefined();
    expect(t.character().hp.temp).toBe(22);
    expect(t.token('Goblin')?.form?.concentration).toBeUndefined();
    expect(applied(t.session.handle(ANA.playerId, { kind: 'form.end', data: { target: { characterId: t.id } } }))).toBe(true);
    expect(t.character().hp.temp).toBe(0);
    expect(t.valid()).toBe(true);
  });

  it('Shapechange cast by a monster: its own token, CR up to the monster CR', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind: 'token.create', data: { mapId: t.mapId, name: 'Brass', position: { x: 500, y: 0 }, size: 'huge', monsterId: 'adult_brass_dragon' } });
    const brass = () => t.token('Brass');
    expect(applied(t.session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: brass()?.id ?? '', spellId: 'shapechange' } }))).toBe(true);
    const entry = t.last('spell_cast');
    // O bloco do dragão conjura sem Concentração.
    expect(entry).toMatchObject({ concentration: false, shape: { target: 'self', maxCr: 13 } });
    const start = (target: { tokenId: string }) => t.session.handle(GM.playerId, { kind: 'form.start', data: { target, monsterId: 'brown_bear', source: { entryId: entry?.id ?? '' } } });
    expect(reason(start({ tokenId: t.token('Goblin')?.id ?? '' }))).toBe('Esta magia não muda a forma deste alvo');
    expect(applied(start({ tokenId: brass()?.id ?? '' }))).toBe(true);
    expect(brass()?.form).toMatchObject({ monsterId: 'brown_bear', keepMental: true, spells: true });
    expect(brass()?.form?.concentration).toBeUndefined();
    expect(brass()?.form?.locked).toBeUndefined();
    expect(brass()?.size).toBe('large');
  });
});
