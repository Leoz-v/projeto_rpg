import { randomUUID } from 'node:crypto';
import { loadSrdCompendium, resolveCreature, resolveSpellParts, summonView } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import druid from '../../../packages/rules-engine/tests/fixtures/wood-elf-druid-3.json';
import { type ChatEntry, type IntentData, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Os blocos que ficam dentro das magias (nota 0126): a variante, o limite por
 * peso, a Resistência compartilhada, o fim com a Concentração e o Life Bond.
 * A conjuração entra direto no chat, com os números de quem conjura (ataque
 * +7, CD 15): o druida de referência não tem estas magias.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);
type Fixture = { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
const creature = (id: string) => resolveCreature(compendium.creatures, compendium.spells, id);

function table() {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, queue.shift() ?? 1) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => creature(id) !== undefined,
    assetExists: () => false,
    pruneSteps: (s) => s,
    itemProblems: () => [],
    characterSheet: (c) => characterSheet(c, compendium).sheet ?? undefined,
    monsterHpMax: (id) => creature(id)?.hp.average,
    creature,
    item: (id) => compendium.items.find((x) => x.id === id),
    spell: (id) => compendium.spells.find((s) => s.id === id),
  });
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mesa', width: 30, height: 30 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Lia' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const fixture = druid as Fixture;
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Lia', position: { x: 0, y: 0 }, size: 'medium', characterId: id, ownerIds: [ANA.playerId] } });
  session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 1000, y: 0 }, size: 'small', monsterId: 'goblin_warrior' } });
  const character = (): SessionCharacter => session.state.characters[id] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const tokens = (source: string) => Object.values(session.state.tokens).filter((t) => t.summon?.source === source);

  /** A conjuração no chat, como o Host a publica, e a Concentração de Lia. */
  const cast = (spellId: string, level: number, abilityModifier = 3): string => {
    const spell = compendium.spells.find((s) => s.id === spellId);
    if (!spell?.summon) throw new Error(spellId);
    const view = summonView(spell.summon, creature, level, spell.level);
    const entryId = randomUUID();
    const entry: ChatEntry = {
      kind: 'spell_cast',
      id: entryId,
      at: 1763769600000,
      authorId: ANA.playerId,
      characterId: id,
      characterName: 'Lia',
      spellName: spell.name,
      level,
      using: 'free',
      castingTime: spell.castingTime,
      range: spell.range,
      duration: spell.duration,
      concentration: spell.concentration,
      description: spell.name,
      notes: [],
      summon: { ...view, ...(view.block ? { block: { ...view.block, params: { level, attackBonus: 7, saveDc: 15, abilityModifier } } } : {}), spellId },
    };
    const concentration = spell.concentration ? { spellId, name: spell.name } : character().concentration;
    session.current = { ...session.current, chat: [...session.current.chat, entry], characters: { ...session.current.characters, [id]: { ...character(), concentration } } };
    return entryId;
  };
  const place = (entryId: string, picks: IntentData<'summon.place'>['picks'], shared?: IntentData<'summon.place'>['shared']) =>
    session.handle(ANA.playerId, { kind: 'summon.place', data: { from: { entryId }, mapId, picks, ...(shared !== undefined ? { shared } : {}) } });
  const at = (x: number) => ({ x, y: 100 });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, mapId, character, last, tokens, cast, place, at, valid };
}

describe('HostSession: spell blocks (note 0126)', () => {
  it('Giant Insect: the chosen variant, the block at the cast level and the caster numbers', () => {
    const t = table();
    const insect = t.cast('giant_insect', 5);
    expect(reason(t.place(insect, [{ at: t.at(100) }]))).toBe('Escolha Centopeia, Aranha, Vespa');
    expect(reason(t.place(insect, [{ variant: 'spider', at: t.at(100) }, { variant: 'wasp', at: t.at(300) }]))).toBe('Giant Insect: no máximo 1 criatura(s)');
    expect(applied(t.place(insect, [{ variant: 'spider', at: t.at(100) }]))).toBe(true);
    const [spider] = t.tokens('Giant Insect');
    expect(spider).toMatchObject({ name: 'Giant Insect (Aranha)', size: 'large', hp: { max: 40 }, ownerIds: [ANA.playerId] });
    expect(spider?.monsterId).toBe('spell_block:giant_insect:spider:5:7:15:3');
    t.queue.push(15, 4, 2);
    const goblin = Object.values(t.session.state.tokens).find((x) => x.name === 'Goblin');
    expect(applied(t.session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { tokenId: spider?.id ?? '', actionId: 'web_bolt' }, targetTokenId: goblin?.id ?? '', visibility: 'public' } }))).toBe(true);
    expect(t.last('attack_roll')).toMatchObject({ label: 'Web Bolt', modifier: 7 });
    // Sai com a Concentração.
    t.session.handle(ANA.playerId, { kind: 'concentration.end', data: { characterId: t.id } });
    expect(t.tokens('Giant Insect')).toEqual([]);
    expect(t.valid()).toBe(true);
  });

  it('Summon Dragon: the caster picks a shared Resistance, which ends with the spell', () => {
    const t = table();
    const dragon = t.cast('summon_dragon', 5);
    expect(reason(t.place(dragon, [{ variant: 'fire', at: t.at(100) }]))).toBe('Escolha uma das Resistências do bloco para quem conjura');
    expect(reason(t.place(dragon, [{ variant: 'fire', at: t.at(100) }], 'radiant'))).toBe('Escolha uma das Resistências do bloco para quem conjura');
    expect(applied(t.place(dragon, [{ variant: 'fire', at: t.at(100) }], 'cold'))).toBe(true);
    const resisted = () => characterSheet(t.character(), compendium).sheet?.defenses.resistances.map((r) => r.damageType) ?? [];
    expect(resisted()).toContain('cold');
    t.session.handle(ANA.playerId, { kind: 'concentration.end', data: { characterId: t.id } });
    expect(resisted()).not.toContain('cold');
    expect(t.tokens('Summon Dragon')).toEqual([]);
  });

  it('Animate Objects: up to the ability modifier, Large counts 2 and Huge 3', () => {
    const t = table();
    const objects = t.cast('animate_objects', 5, 3);
    expect(reason(t.place(objects, [{ variant: 'huge', at: t.at(100) }, { variant: 'tiny', at: t.at(500) }]))).toBe(
      'Animate Objects: até 3 (Médio ou menor conta 1, Grande 2, Enorme 3); escolhidos 4',
    );
    expect(applied(t.place(objects, [{ variant: 'large', at: t.at(100) }, { variant: 'medium', at: t.at(400) }]))).toBe(true);
    expect(t.tokens('Animate Objects').map((x) => [x.name, x.size, x.hp?.max])).toEqual([
      ['Animated Object (Grande)', 'large', 20],
      ['Animated Object (Médio)', 'medium', 10],
    ]);
  });

  it('Find Steed: one at a time, Life Bond on a level 1+ healing spell within 5 feet', () => {
    const t = table();
    expect(applied(t.place(t.cast('find_steed', 2), [{ variant: 'celestial', at: t.at(100) }]))).toBe(true);
    const steed = () => t.tokens('Find Steed')[0];
    expect(steed()).toMatchObject({ name: 'Otherworldly Steed (Celestial)', hp: { max: 25 } });
    expect(applied(t.place(t.cast('find_steed', 2), [{ variant: 'fey', at: t.at(100) }]))).toBe(true);
    expect(t.tokens('Find Steed').map((x) => x.name)).toEqual(['Otherworldly Steed (Fada)']);
    // Lia e o corcel feridos; Cure Wounds em Lia cura os dois.
    const lia = Object.values(t.session.state.tokens).find((x) => x.characterId === t.id);
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { characterId: t.id }, change: { kind: 'damage', amount: 10 } } });
    t.session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId: steed()?.id ?? '' }, change: { kind: 'damage', amount: 20 } } });
    const cure = compendium.spells.find((s) => s.id === 'cure_wounds');
    if (!cure) throw new Error('cure_wounds');
    const entryId = randomUUID();
    const entry: ChatEntry = {
      kind: 'spell_cast', id: entryId, at: 1763769600000, authorId: ANA.playerId, characterId: t.id, characterName: 'Lia', spellName: 'Cure Wounds', level: 1,
      using: 'free', castingTime: 'Action', range: 'Touch', duration: 'Instantaneous', concentration: false, description: 'Cure Wounds', notes: [],
      effect: { spellId: 'cure_wounds', ability: 'wis', saveDc: 15, attackBonus: 7, parts: resolveSpellParts(cure, { slotLevel: 1, characterLevel: 3, modifier: 3 }) },
    };
    t.session.current = { ...t.session.current, chat: [...t.session.current.chat, entry] };
    t.queue.push(3, 3);
    expect(applied(t.session.handle(ANA.playerId, { kind: 'spell.effect', data: { entryId, part: 0, targetTokenIds: [lia?.id ?? ''] } }))).toBe(true);
    const healed = 10 - t.character().hp.damage;
    expect(healed).toBeGreaterThan(0);
    expect(steed()?.hp?.damage).toBe(20 - healed);
    expect(t.last('spell_applied')?.results[0]?.notes.join(' ')).toContain('Life Bond');
  });
});
