import { randomUUID } from 'node:crypto';
import { type Effect, loadSrdCompendium } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import tieflingRogue from '../../../packages/rules-engine/tests/fixtures/tiefling-rogue-5.json';
import { type ChatEntry, type Intent, type SessionCharacter, SessionStateSchema } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession } from './executor';
import { redactEntry } from './visibility';

/**
 * Regras passivas na rolagem (nota 0086): Evasion, Elusive e Savage Attacker.
 * Ladino 5: DES +7 na salvaguarda, Rapier +7 (1d8+4), Savage Attacker.
 */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const NOT_INCAPACITATED = { not: { hasCondition: 'incapacitated' } };

function table() {
  const queue: number[] = [];
  const session = new HostSession({ id: randomUUID(), name: 'Cripta' }, GM, {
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
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Cripta', width: 20, height: 20 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Lia' } });
  const id = Object.keys(session.state.characters)[0] ?? '';
  const fixture = tieflingRogue as unknown as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  const place = (name: string, x: number, data: Partial<Extract<Intent, { kind: 'token.create' }>['data']>) => {
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x, y: 0 }, size: 'medium', ...data } });
    return Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
  };
  const lia = place('Lia', 0, { characterId: id, ownerIds: [ANA.playerId] });
  const goblin = place('Goblin', 100, { monsterId: 'goblin_warrior' });
  const assassin = place('Assassino', 200, { monsterId: 'assassin' });
  session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: 'rapier' } });
  const rapier = (session.state.characters[id] as SessionCharacter).inventory.items[0]?.instanceId ?? '';
  session.handle(ANA.playerId, { kind: 'inventory.update', data: { characterId: id, instanceId: rapier, equipped: true } });
  const last = <K extends ChatEntry['kind']>(kind: K) => session.state.chat.findLast((e): e is Extract<ChatEntry, { kind: K }> => e.kind === kind);
  const adjust = (effects: unknown[]) => session.handle(GM.playerId, { kind: 'adjustment.add', data: { characterId: id, name: 'Teste', effects: effects as Effect[] } });
  /** Uma explosão de trovão (DES CD 15, 4d6, metade no sucesso), d6 todos 6 = 24, depois os d20 dos alvos. A Tiefling resiste a fogo. */
  const fireball = (targets: string[], ...saves: number[]) => {
    queue.push(6, 6, 6, 6, ...saves);
    session.handle(GM.playerId, { kind: 'save.force', data: { source: { custom: { name: 'Explosão', ability: 'dex', dc: 15, damage: [{ dice: '4d6', type: 'thunder' }], onSuccess: 'half' } }, targetTokenIds: targets, visibility: 'public' } });
    return last('save_roll');
  };
  const condition = (tokenId: string, c: 'incapacitated' | 'stunned') => session.handle(GM.playerId, { kind: 'condition.add', data: { target: { tokenId }, condition: c } });
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, queue, id, lia, goblin, assassin, rapier, last, adjust, fireball, condition, valid };
}

describe('HostSession: Evasion (note 0086)', () => {
  it('a character with Evasion takes nothing on a success and half on a failure', () => {
    const t = table();
    t.adjust([{ type: 'evasion', ability: 'dex', when: NOT_INCAPACITATED }]);
    // Sucesso: d20 10 + 7 = 17.
    expect(t.fireball([t.lia], 10)?.results[0]).toMatchObject({ success: true, damage: { total: 0 } });
    // Falha: d20 1 + 7 = 8; metade de 24.
    expect(t.fireball([t.lia], 1)?.results[0]).toMatchObject({ success: false, damage: { total: 12 } });
    // Incapacitado, não vale.
    t.condition(t.lia, 'incapacitated');
    expect(t.fireball([t.lia], 1)?.results[0]).toMatchObject({ success: false, damage: { total: 24 } });
    expect(t.valid()).toBe(true);
  });

  it('the Assassin trait, also only when not Incapacitated', () => {
    const t = table();
    // Assassin: DES +7 na salvaguarda. Sucesso (10 + 7) sem dano; o Goblin (2 + 2) sofre tudo.
    const save = t.fireball([t.assassin, t.goblin], 10, 2);
    expect(save?.results.map((r) => [r.targetName, r.success, r.damage?.total])).toEqual([
      ['Assassino', true, 0],
      ['Goblin', false, 24],
    ]);
    t.condition(t.assassin, 'stunned');
    expect(t.fireball([t.assassin], 1)?.results[0]?.damage?.total).toBe(24);
  });
});

describe('HostSession: Elusive (note 0086)', () => {
  it('no attack against the character has Advantage, unless it is Incapacitated', () => {
    const t = table();
    t.adjust([{ type: 'attacks_against', mode: 'no_advantage', when: NOT_INCAPACITATED }]);
    const scimitar = (advantage: boolean, ...rolls: number[]) => {
      t.queue.push(...rolls);
      t.session.handle(GM.playerId, { kind: 'attack.make', data: { attacker: { tokenId: t.goblin, actionId: 'scimitar' }, targetTokenId: t.lia, visibility: 'public', ...(advantage ? { advantage } : {}) } });
      return t.last('attack_roll');
    };
    const blocked = scimitar(true, 3);
    expect(blocked).toMatchObject({ mode: 'normal', advantage: [], dice: [3] });
    expect(blocked?.reminders).toContain('Teste: sem Vantagem (Declarada na rolagem)');
    t.condition(t.lia, 'incapacitated');
    expect(scimitar(true, 3, 18)).toMatchObject({ mode: 'advantage', dice: [3, 18] });
  });
});

describe('HostSession: Savage Attacker (note 0086)', () => {
  it('the weapon dice twice on a hit, keeping the higher; once per turn in combat', () => {
    const t = table();
    const stab = (...rolls: number[]) => {
      t.queue.push(...rolls);
      t.session.handle(ANA.playerId, { kind: 'attack.make', data: { attacker: { characterId: t.id, instanceId: t.rapier }, targetTokenId: t.goblin, visibility: 'public' } });
      return t.last('attack_roll');
    };
    // d20 15 acerta; 1d8 2 e 7: fica o 7, +4.
    const first = stab(15, 2, 7);
    expect(first?.damage?.total).toBe(11);
    if (!first?.damage?.discardedWeaponRoll) throw new Error('dados descartados ausentes');
    const discarded = { type: 'piercing', rolls: [{ sides: 8, value: 2 }],
      diceTerms: [{ sides: 8, count: 1, total: 0, results: [{ face: 2, status: 'discarded' }] }] };
    expect(first.damage.discardedWeaponRoll).toEqual(discarded);
    const bystander = { role: 'player' as const, playerId: randomUUID() };
    expect(redactEntry(first, bystander, t.session.state.tokens)).toMatchObject({ damage: { total: 11 } });
    expect(redactEntry(first, bystander, t.session.state.tokens)).not.toHaveProperty('damage.discardedWeaponRoll');
    const sourceOnly = redactEntry(first, bystander, t.session.state.tokens, tokenId => tokenId === t.lia);
    expect(sourceOnly).toMatchObject({ damage: { discardedWeaponRoll: { rolls: discarded.rolls } } });
    expect(sourceOnly).not.toHaveProperty('damage.discardedWeaponRoll.diceTerms');
    expect(redactEntry(first, bystander, t.session.state.tokens, tokenId => tokenId === t.lia || tokenId === t.goblin))
      .toHaveProperty('damage.discardedWeaponRoll', discarded);
    expect(redactEntry(first, bystander, t.session.state.tokens)).not.toHaveProperty('damage.groups.0.diceTerms');
    expect(first.damage.groups[0]?.diceTerms).toMatchObject([{ count: 1, sides: 8, total: 7 }]);
    expect(t.valid()).toBe(true);
    expect(first.notes.find((n) => n.includes('rolados duas vezes'))).toContain('(7 e 2), fica o 7');
    // Fora do combate vale sempre; no combate, uma vez por turno.
    t.queue.push(20, 1);
    t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.lia, t.goblin] } });
    expect(stab(15, 2, 7)?.damage?.total).toBe(11);
    // O segundo no turno: com a Vantagem do Vex do Rapier (15 e 15), 1d8 = 2 só uma vez.
    const second = stab(15, 15, 2);
    expect(second?.damage?.total).toBe(6);
    expect(second?.damage?.discardedWeaponRoll).toBeUndefined();
    expect(second?.notes.some((n) => n.includes('rolados duas vezes'))).toBe(false);
    expect(t.session.state.combat?.usedRiders?.map((u) => u.riderId)).toEqual(['damage_twice']);
  });
});

describe('HostSession: native ability checks', () => {
  it('records the current character finish on a real roll without restyling prior results', () => {
    const t = table();
    const data = { target: { characterId: t.id }, finish: 'jade' } as const;
    const other = { playerId: randomUUID(), displayName: 'Outro' };
    t.session.connect(other);
    expect(t.session.handle(other.playerId, { kind: 'dice.actor_finish', data }).result).toMatchObject({ code: 'not_allowed' });
    expect(t.session.handle(ANA.playerId, { kind: 'dice.actor_finish', data }).result.status).toBe('applied');
    const style = { target: data.target, scope: 'd20', style: { diceColor: '#123456' } } as const;
    expect(t.session.handle(other.playerId, { kind: 'dice.actor_style', data: style }).result).toMatchObject({ code: 'not_allowed' });
    expect(t.session.handle(ANA.playerId, { kind: 'dice.actor_style', data: style }).result.status).toBe('applied');
    const roll = () => t.session.handle(ANA.playerId, { kind: 'roll.d20', data: {
      characterId: t.id, target: { kind: 'ability', ability: 'dex' }, visibility: 'public',
    } });
    t.queue.push(11, 12);
    expect(roll().result.status).toBe('applied');
    const first = t.last('d20_roll');
    expect(first).toMatchObject({ natural: 11, diceFinish: 'jade', diceStyles: { d20: style.style } });
    expect(t.session.handle(ANA.playerId, { kind: 'dice.actor_style', data: { ...style, style: null } }).result.status).toBe('applied');
    expect(t.session.handle(ANA.playerId, { kind: 'dice.actor_finish', data: { ...data, finish: null } }).result.status).toBe('applied');
    expect(roll().result.status).toBe('applied');
    expect(t.last('d20_roll')).not.toHaveProperty('diceFinish');
    expect(t.last('d20_roll')).not.toHaveProperty('diceStyles');
    expect(t.session.state.chat.find(e => e.id === first?.id)).toHaveProperty('diceStyles', { d20: style.style });
    expect(t.session.state.chat.find(e => e.id === first?.id)).toHaveProperty('diceFinish', 'jade');
    expect(t.valid()).toBe(true);
  });
  it('projects NPC finishes only for a controlled or precisely perceived source', () => {
    const t = table();
    const data = { target: { tokenId: t.goblin }, finish: 'ember' } as const;
    expect(t.session.handle(ANA.playerId, { kind: 'dice.actor_finish', data }).result).toMatchObject({ code: 'not_allowed' });
    expect(t.session.handle(GM.playerId, { kind: 'dice.actor_finish', data }).result.status).toBe('applied');
    const style = { material: 'metal' } as const;
    expect(t.session.handle(GM.playerId, { kind: 'dice.actor_style', data: { target: data.target, scope: 'd20', style } }).result.status).toBe('applied');
    t.queue.push(13);
    expect(t.session.handle(GM.playerId, { kind: 'roll.npc_d20', data: {
      tokenId: t.goblin, target: { kind: 'ability', ability: 'dex' }, visibility: 'public',
    } }).result.status).toBe('applied');
    const roll = t.last('npc_d20_roll');
    if (!roll) throw new Error('rolagem ausente');
    expect(roll).toMatchObject({ natural: 13, diceFinish: 'ember', diceStyles: { d20: style } });
    const viewer = { playerId: ANA.playerId, role: 'player' as const };
    expect(redactEntry(roll, viewer, t.session.state.tokens)).not.toHaveProperty('diceFinish');
    expect(redactEntry(roll, viewer, t.session.state.tokens)).not.toHaveProperty('diceStyles');
    expect(redactEntry(roll, viewer, t.session.state.tokens, id => id === t.goblin)).toHaveProperty('diceStyles', { d20: style });
    expect(redactEntry(roll, viewer, t.session.state.tokens, id => id === t.goblin)).toHaveProperty('diceFinish', 'ember');
    expect(redactEntry({ ...roll, concealed: [{ tokenId: t.goblin, name: 'Goblin' }] }, viewer, t.session.state.tokens, () => true)).not.toHaveProperty('diceFinish');
  });

  it('records the right finish per actor and omits the NPC finish when the viewer cannot identify it', () => {
    const t = table();
    t.session.handle(ANA.playerId, { kind: 'dice.actor_finish', data: { target: { characterId: t.id }, finish: 'jade' } });
    t.session.handle(GM.playerId, { kind: 'dice.actor_finish', data: { target: { tokenId: t.goblin }, finish: 'ember' } });
    t.queue.push(17, 9);
    expect(t.session.handle(GM.playerId, { kind: 'combat.start', data: { tokenIds: [t.lia, t.goblin] } }).result.status).toBe('applied');
    const initiative = t.last('initiative_roll');
    expect(initiative?.results).toMatchObject([{ tokenId: t.lia, diceFinish: 'jade', dice: [17] }, { tokenId: t.goblin, diceFinish: 'ember', dice: [9] }]);
    expect(t.session.viewFor(ANA.playerId).chat.findLast(e => e.kind === 'initiative_roll')?.results).toMatchObject([{ tokenId: t.lia, diceFinish: 'jade' }]);
    const saved = t.session.handle(GM.playerId, { kind: 'save.force', data: {
      source: { custom: { name: 'Teste', ability: 'dex', dc: 15, damage: [], onSuccess: 'none' } },
      targetTokenIds: [t.lia, t.goblin], visibility: 'public',
    } });
    expect(saved.result.status).toBe('applied');
    const save = t.last('save_roll');
    if (!save) throw new Error('salvaguarda ausente');
    expect(save.results.map(result => result.diceFinish)).toEqual(['jade', 'ember']);
    const viewer = { role: 'player' as const, playerId: ANA.playerId };
    const projected = redactEntry(save, viewer, t.session.state.tokens);
    expect(projected.kind === 'save_roll' && projected.results.map(result => result.diceFinish)).toEqual(['jade', undefined]);
    const hidden = redactEntry({ ...save, concealed: [{ tokenId: t.goblin, name: 'Goblin' }] }, viewer, t.session.state.tokens, () => true);
    expect(hidden.kind === 'save_roll' && hidden.results.map(result => result.diceFinish)).toEqual(['jade']);
    expect(t.valid()).toBe(true);
  });

  it('uses the derived check modifier and host RNG, with effects and declared circumstances', () => {
    const t = table();
    const target = { kind: 'ability' as const, ability: 'dex' as const };
    t.queue.push(10);
    t.session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: t.id, target, visibility: 'public' } });
    const initial = t.last('d20_roll');
    expect(initial).toMatchObject({ target, natural: 10, critical: false, fumble: false });
    if (!initial) throw new Error('rolagem ausente');
    t.adjust([{ type: 'flat_bonus', target: 'check.dex', value: 3 }, { type: 'advantage', target: 'check.dex' }]);
    t.queue.push(7, 16);
    t.session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: t.id, target, visibility: 'gm' } });
    expect(t.last('d20_roll')).toMatchObject({ target, mode: 'advantage', dice: [7, 16], natural: 16, modifier: initial.modifier + 3, visibility: 'gm' });
    t.queue.push(20);
    t.session.handle(ANA.playerId, { kind: 'roll.d20', data: { characterId: t.id, target, visibility: 'public', disadvantage: true } });
    expect(t.last('d20_roll')).toMatchObject({ mode: 'normal', natural: 20, critical: false, fumble: false });
    expect(t.valid()).toBe(true);
  });
});

describe('HostSession: group rolls', () => {
  it('validates membership, revision and GM before publishing native rolls', () => {
    const t = table();
    t.session.handle(GM.playerId, { kind:'group.create', data:{name:'Grupo',description:'',memberIds:[t.id]} });
    const group = Object.values(t.session.state.groups ?? {})[0];
    if (!group) throw new Error('grupo ausente');
    const data = { groupId:group.id, expectedRevision:group.revision, memberIds:[t.id], target:{kind:'skill' as const,skill:'stealth' as const}, mode:'advantage' as const,visibility:'gm' as const };
    t.queue.push(4,17);
    const before = t.session.state.chat.length;
    expect(t.session.handle(ANA.playerId,{kind:'group.roll',data}).result.status).toBe('rejected');
    expect(t.session.handle(GM.playerId,{kind:'group.roll',data:{...data,expectedRevision:group.revision+1}}).result.status).toBe('rejected');
    expect(t.session.handle(GM.playerId,{kind:'group.roll',data:{...data,memberIds:[t.id,randomUUID()]}}).result.status).toBe('rejected');
    expect(t.session.state.chat.length).toBe(before);
    expect(t.session.handle(GM.playerId,{kind:'group.roll',data}).result.status).toBe('applied');
    expect(t.last('d20_roll')).toMatchObject({characterId:t.id,target:data.target,visibility:'gm',mode:'advantage',natural:17});
    expect(t.valid()).toBe(true);
  });
});
