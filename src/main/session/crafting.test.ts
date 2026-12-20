import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, type CraftChoice } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import fighter from '../../../packages/rules-engine/tests/fixtures/dwarf-fighter-5.json';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { type ChatEntry, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession, type IntentOutcome } from './executor';

/** Fabricação (nota 0135): o projeto no personagem, pago ao começar, com os dias de trabalho. */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };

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
  const ids: Record<string, string> = {};
  const hero = (name: string, fixture: Fixture) => {
    const before = new Set(Object.keys(session.state.characters));
    session.handle(ANA.playerId, { kind: 'character.create', data: { name } });
    const id = Object.keys(session.state.characters).find((k) => !before.has(k)) ?? '';
    session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
    session.handle(GM.playerId, { kind: 'inventory.currency', data: { characterId: id, currency: { cp: 0, sp: 0, ep: 0, gp: 2000, pp: 0 } } });
    ids[name] = id;
  };
  hero('Maga', wizard as Fixture);
  hero('Bruno', fighter as Fixture);
  const character = (name = 'Maga'): SessionCharacter => session.state.characters[ids[name] ?? ''] as SessionCharacter;
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const start = (choice: CraftChoice, extra: { place?: 'city' | 'settlement'; override?: true; baseInstanceId?: string } = {}, name = 'Maga', as = ANA.playerId) =>
    session.handle(as, { kind: 'craft.start', data: { characterId: ids[name] ?? '', choice, ...extra } });
  const project = (name = 'Maga') => character(name).crafting.at(-1);
  const work = (days: number, helpers: string[] = [], name = 'Maga', as = ANA.playerId) =>
    session.handle(as, { kind: 'craft.work', data: { characterId: ids[name] ?? '', projectId: project(name)?.id ?? '', days, ...(helpers.length > 0 ? { helperIds: helpers.map((h) => ids[h] ?? '') } : {}) } });
  const gold = (name = 'Maga') => character(name).inventory.currency.gp;
  const give = (itemId: string, name = 'Maga') => session.handle(GM.playerId, { kind: 'inventory.add', data: { characterId: ids[name] ?? '', itemId } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, ids, character, last, start, project, work, gold, give, valid };
}

describe('HostSession: crafting (note 0135)', () => {
  it('scribes a Spell Scroll of a prepared spell with the scribe DC and attack bonus', () => {
    const t = table();
    expect(reason(t.start({ kind: 'scroll', spellId: 'cure_wounds' }))).toBe('Maga precisa de Cure Wounds preparada');
    expect(reason(t.start({ kind: 'scroll', spellId: 'fire_bolt' }, {}, 'Bruno'))).toBe('Bruno precisa de proficiência em Arcanismo ou com Calligrapher\'s Supplies; Fire Bolt preparada');
    expect(applied(t.start({ kind: 'scroll', spellId: 'fire_bolt' }))).toBe(true);
    expect(t.gold()).toBe(1985);
    expect(t.project()).toMatchObject({ kind: 'scroll', name: 'Spell Scroll (Fire Bolt)', daysTotal: 1, daysDone: 0, paidCp: 1500, scribed: { saveDc: 15, attackBonus: 7 } });
    expect(t.last('crafting')).toMatchObject({ event: 'started', progress: { done: 0, total: 1 }, notes: ['1 dia(s) de 8 horas; matéria-prima 15 PO', 'CD 15, ataque +7'] });
    expect(applied(t.work(1))).toBe(true);
    expect(t.character().crafting).toEqual([]);
    expect(t.character().inventory.items.at(-1)).toMatchObject({ itemId: 'spell_scroll', variantId: 'cantrip', spellId: 'fire_bolt', scribed: { saveDc: 15, attackBonus: 7 }, quantity: 1 });
    expect(t.last('crafting')).toMatchObject({ event: 'completed', progress: { done: 1, total: 1 } });
    expect(t.valid()).toBe(true);
  });

  it('crafts a nonmagical item with the tool in the pack, half the price and the days by price', () => {
    const t = table();
    expect(reason(t.start({ kind: 'item', itemId: 'ink' }))).toBe("Maga precisa de Calligrapher's Supplies na mochila");
    expect(reason(t.start({ kind: 'item', itemId: 'ink' }, {}, 'Bruno'))).toBe("Bruno precisa de proficiência com Calligrapher's Supplies");
    t.give('calligraphers_supplies');
    t.give('ink');
    expect(applied(t.start({ kind: 'item', itemId: 'ink' }))).toBe(true);
    expect(t.project()).toMatchObject({ daysTotal: 1, paidCp: 500, requirements: { tools: ['calligraphers_supplies'], arcana: 'no' } });
    t.work(1);
    // A tinta igual na mochila só ganha quantidade.
    expect(t.character().inventory.items.filter((e) => e.itemId === 'ink')).toMatchObject([{ quantity: 2 }]);
  });

  it('lets the GM release the requirements; assistants divide the time', () => {
    const t = table();
    expect(reason(t.start({ kind: 'item', itemId: 'plate_armor' }, { override: true }, 'Bruno'))).toBe('Só o mestre libera os requisitos');
    expect(applied(t.start({ kind: 'item', itemId: 'plate_armor' }, { override: true }, 'Bruno', GM.playerId))).toBe(true);
    expect(t.gold('Bruno')).toBe(1250);
    expect(t.project('Bruno')).toMatchObject({ daysTotal: 150, paidCp: 75000, override: true });
    expect(reason(t.work(10, ['Maga', 'Maga'], 'Bruno'))).toBeUndefined();
    expect(t.project('Bruno')?.daysDone).toBe(20);
    expect(t.last('crafting')?.notes).toEqual(['10 dia(s) com Maga: 20/150']);
    t.session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Caio' } });
    const caio = Object.values(t.session.state.characters).find((c) => c.name === 'Caio')?.id ?? '';
    expect(reason(t.session.handle(ANA.playerId, { kind: 'craft.work', data: { characterId: t.ids['Bruno'] ?? '', projectId: t.project('Bruno')?.id ?? '', days: 1, helperIds: [t.ids['Maga'] ?? '', caio] } }))).toBe('Mais de um ajudante só com o mestre');
    expect(applied(t.session.handle(ANA.playerId, { kind: 'craft.cancel', data: { characterId: t.ids['Bruno'] ?? '', projectId: t.project('Bruno')?.id ?? '' } }))).toBe(true);
    expect(t.character('Bruno').crafting).toEqual([]);
    expect(t.last('crafting')).toMatchObject({ event: 'cancelled', notes: ['Depois de 20/150 dia(s); a matéria-prima (750 PO) não volta'] });
    expect(t.gold('Bruno')).toBe(1250);
  });

  it('crafts a magic item with Arcana, the category tool, its spells prepared and the materials roll', () => {
    const t = table();
    expect(reason(t.start({ kind: 'magic', itemId: 'wand_of_magic_missiles' }, { place: 'city' }))).toBe("Maga precisa de proficiência com Woodcarver's Tools");
    t.session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: t.ids['Maga'] ?? '', name: 'Aprendiz de entalhador', effects: [{ type: 'grant_proficiency', category: 'tool', id: 'woodcarvers_tools' }] } });
    t.give('woodcarvers_tools');
    expect(reason(t.start({ kind: 'magic', itemId: 'wand_of_magic_missiles' }))).toBe('Diga onde procurar os materiais: na cidade ou noutro povoado');
    // Sem os materiais (d100 acima de 25 no povoado): nada é pago.
    t.queue.push(60);
    expect(applied(t.start({ kind: 'magic', itemId: 'wand_of_magic_missiles' }, { place: 'settlement' }))).toBe(true);
    expect(t.last('crafting')).toMatchObject({ event: 'unavailable', materialsRoll: 60, notes: ['Materiais no povoado: d100 = 60 (até 25 acha)', 'Sem os materiais: espere pelo menos 7 dias antes de procurar de novo. Nada foi pago.'] });
    expect(t.character().crafting).toEqual([]);
    expect(t.gold()).toBe(2000);
    t.queue.push(60);
    expect(applied(t.start({ kind: 'magic', itemId: 'wand_of_magic_missiles' }, { place: 'city' }))).toBe(true);
    expect(t.last('crafting')).toMatchObject({ event: 'started', materialsRoll: 60 });
    expect(t.valid()).toBe(true);
    expect(t.project()).toMatchObject({ kind: 'magic', name: 'Wand of Magic Missiles', daysTotal: 10, paidCp: 20000, requirements: { tools: ['woodcarvers_tools'], arcana: 'required', spells: ['magic_missile'] } });
    t.work(10);
    expect(t.last('crafting')).not.toHaveProperty('materialsRoll');
    expect(t.character().inventory.items.at(-1)).toMatchObject({ itemId: 'wand_of_magic_missiles' });
  });

  it('adds the base item price to a magic weapon, or takes the base from the pack; consumables take half', () => {
    const t = table();
    t.start({ kind: 'magic', itemId: 'weapon_plus', variantId: 'plus_1', baseItemId: 'longsword' }, { override: true }, 'Maga', GM.playerId);
    expect(t.last('crafting')).not.toHaveProperty('materialsRoll');
    expect(t.project()).toMatchObject({ name: 'Weapon, +1 (Longsword)', daysTotal: 10, paidCp: 20000 + 1500 });
    t.give('longsword', 'Bruno');
    const sword = t.character('Bruno').inventory.items.find((e) => e.itemId === 'longsword')?.instanceId ?? '';
    t.start({ kind: 'magic', itemId: 'weapon_plus', variantId: 'plus_1', baseItemId: 'longsword' }, { override: true, baseInstanceId: sword }, 'Bruno', GM.playerId);
    expect(t.project('Bruno')?.paidCp).toBe(20000);
    expect(t.character('Bruno').inventory.items.some((e) => e.itemId === 'longsword')).toBe(false);
    t.start({ kind: 'magic', itemId: 'potion_of_healing', variantId: 'greater' }, { override: true }, 'Bruno', GM.playerId);
    expect(t.project('Bruno')).toMatchObject({ daysTotal: 5, paidCp: 10000 });
    t.start({ kind: 'healing_potion' }, { override: true }, 'Bruno', GM.playerId);
    expect(t.project('Bruno')).toMatchObject({ daysTotal: 1, paidCp: 2500, variantId: 'healing' });
    expect(t.valid()).toBe(true);
  });
});
