import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type ChatEntry, SessionStateSchema } from '../../shared/protocol';
import { HostSession, type IntentOutcome } from './executor';

/**
 * Traços do bloco nas rolagens do Host (nota 0093): Pack Tactics pelo mapa,
 * Blood Frenzy, Bloodied Frenzy, Blurred Form, Magic Resistance, Greater
 * Magic Resistance e Reflective Carapace. A Ana controla o Herói (um goblin),
 * o alvo dos monstros do mestre. Uma célula = 100 unidades = 5 ft.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';

type Attack = Extract<ChatEntry, { kind: 'attack_roll' }>;
type Save = Extract<ChatEntry, { kind: 'save_roll' }>;

function table(rolls: number[] = [10]) {
  let i = 0;
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, rolls[i++ % rolls.length] ?? 1) },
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
  /** Um token na célula (x, y). */
  const place = (name: string, monsterId: string, x: number, y: number, ownerIds: string[] = []) => {
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: x * 100, y: y * 100 }, size: 'medium', monsterId, ownerIds } });
    return id(name);
  };
  const hero = place('Herói', 'goblin_warrior', 10, 10, [ANA.playerId]);
  const attack = (from: string, actionId: string, target = hero): Attack => {
    session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: id(from), actionId }, targetTokenId: target, visibility: 'public' } });
    return session.state.chat.findLast((e) => e.kind === 'attack_roll') as Attack;
  };
  const damage = (tokenId: string, amount: number) => session.handle(GM.playerId, { kind: 'hp.change', data: { target: { tokenId }, change: { kind: 'damage', amount } } });
  const condition = (tokenId: string, c: 'incapacitated') => session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId }, condition: c } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, hero, id, place, attack, damage, condition, valid };
}

describe('HostSession: monster traits in the rolls (note 0093)', () => {
  it('Pack Tactics: Advantage with a non-Incapacitated ally of the attacker within 5 ft of the target, by the map', () => {
    const t = table();
    t.place('Lobo', 'wolf', 9, 10);
    // Um aliado do Herói ao lado não conta: é do outro lado da mesa.
    t.place('Amigo', 'goblin_warrior', 11, 10, [ANA.playerId]);
    expect(t.attack('Lobo', 'bite')).toMatchObject({ mode: 'normal', advantage: [] });
    const pack = t.place('Matilha', 'wolf', 10, 11);
    expect(t.attack('Lobo', 'bite')).toMatchObject({ mode: 'advantage', advantage: ['Pack Tactics'] });
    t.condition(pack, 'incapacitated');
    expect(t.attack('Lobo', 'bite').mode).toBe('normal');
    expect(t.valid()).toBe(true);
  });

  it('Blood Frenzy: Advantage against a target that is missing Hit Points', () => {
    const t = table();
    t.place('Sahuagin', 'sahuagin_warrior', 9, 10);
    expect(t.attack('Sahuagin', 'claw').mode).toBe('normal');
    t.damage(t.hero, 1);
    expect(t.attack('Sahuagin', 'claw')).toMatchObject({ mode: 'advantage', advantage: ['Blood Frenzy'] });
  });

  it('Bloodied Frenzy: Advantage on attacks and saves while Bloodied', () => {
    const t = table();
    const berserker = t.place('Berserker', 'berserker', 9, 10);
    expect(t.attack('Berserker', 'greataxe').mode).toBe('normal');
    // 67 PV: com 34 de dano, fica com 33, Sangrando.
    t.damage(berserker, 34);
    expect(t.attack('Berserker', 'greataxe')).toMatchObject({ mode: 'advantage', advantage: ['Bloodied Frenzy'] });
    t.session.handle(GM.playerId, {
      kind: 'save.force',
      data: { source: { custom: { name: 'Armadilha', ability: 'dex', dc: 12, damage: [], onSuccess: 'none' } }, targetTokenIds: [berserker], visibility: 'public' },
    });
    expect((t.session.state.chat.findLast((e) => e.kind === 'save_roll') as Save).results[0]).toMatchObject({ mode: 'advantage', advantage: ['Bloodied Frenzy'] });
  });

  it('Blurred Form: attacks against the mephit have Disadvantage, unless it is Incapacitated', () => {
    const t = table();
    const mephit = t.place('Mefite', 'steam_mephit', 11, 10);
    t.place('Goblin', 'goblin_warrior', 12, 10);
    expect(t.attack('Goblin', 'scimitar', mephit)).toMatchObject({ mode: 'disadvantage', disadvantage: ['Blurred Form'] });
    t.condition(mephit, 'incapacitated');
    expect(t.attack('Goblin', 'scimitar', mephit).disadvantage).not.toContain('Blurred Form');
  });

  it('Magic Resistance: Advantage on saves against spells', () => {
    const t = table([3]);
    const balor = t.place('Balor', 'balor', 15, 15);
    t.place('Mago', 'mage', 20, 20);
    t.session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: t.id('Mago'), spellId: 'fireball' } });
    const cast = t.session.state.chat.findLast((e) => e.kind === 'spell_cast');
    expect(applied(t.session.handle(GM.playerId, { kind: 'spell.effect', data: { entryId: cast?.id ?? '', part: 0, targetTokenIds: [balor] } }))).toBe(true);
    expect((t.session.state.chat.findLast((e) => e.kind === 'save_roll') as Save).results[0]).toMatchObject({ mode: 'advantage', advantage: ['Magic Resistance'] });
  });

  it('Greater Magic Resistance: spell attacks miss, even on a 20; Reflective Carapace sends the ray back on a 6', () => {
    const t = table([20]);
    const rakshasa = t.place('Rakshasa', 'rakshasa', 15, 15);
    const tarrasque = t.place('Tarrasque', 'tarrasque', 5, 5);
    t.place('Dragão', 'adult_red_dragon', 20, 20);
    const ray = (target: string): Attack => {
      t.session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: t.id('Dragão'), spellId: 'scorching_ray' } });
      const cast = t.session.state.chat.findLast((e) => e.kind === 'spell_cast');
      t.session.handle(GM.playerId, { kind: 'spell.effect', data: { entryId: cast?.id ?? '', part: 0, targetTokenIds: [target] } });
      return t.session.state.chat.findLast((e) => e.kind === 'attack_roll') as Attack;
    };
    expect(ray(rakshasa)).toMatchObject({ natural: 20, hit: false, notes: ['Erra sozinho: Greater Magic Resistance'] });
    expect(Object.values(t.session.state.proposals)).toEqual([]);
    // Reflective Carapace (nota 0138): sem efeito no Tarrasque; no 6 do d6, o raio volta para o dragão.
    const back = ray(tarrasque);
    const atTarrasque = t.session.state.chat.findLast((e): e is Attack => e.kind === 'attack_roll' && e.targetTokenId === tarrasque);
    expect(atTarrasque).toMatchObject({ hit: false, reflectionDie: { sides: 6, value: 6 }, notes: ['Reflective Carapace: d6 = 6, a magia volta para quem conjurou'] });
    expect(back).toMatchObject({ targetTokenId: t.id('Dragão'), hit: true, notes: ['Refletida por Tarrasque'] });
    // Um ataque com arma acerta normalmente.
    t.place('Goblin', 'goblin_warrior', 16, 15);
    expect(t.attack('Goblin', 'scimitar', rakshasa).hit).toBe(true);
  });
});
