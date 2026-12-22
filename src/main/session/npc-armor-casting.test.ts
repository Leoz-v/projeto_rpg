import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { npcDefenseView } from '../compendium';
import { type Intent, SessionStateSchema } from '../../shared/protocol';
import { HostSession, type IntentOutcome } from './executor';
import { npcArmorCastBlocked } from './token-block';

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const item = (id: string) => compendium.items.find(x => x.id === id);
const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';

describe('NPC armor and statblock spellcasting', () => {
  it.each([
    { monsterId: 'mage', spellId: 'fireball', actionId: undefined },
    { monsterId: 'mage', spellId: 'misty_step', actionId: 'misty_step' },
    { monsterId: 'pit_fiend', spellId: 'fireball', actionId: 'hellfire_spellcasting' },
  ])('blocks untrained armor consistently on $monsterId / $spellId / $actionId', ({ monsterId, spellId, actionId }) => {
    const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
      rng: { roll: sides => Math.min(sides, 10) },
      now: () => 1763769600000,
      newId: randomUUID,
      monsterExists: id => compendium.creatures.some(c => c.id === id),
      assetExists: () => false,
      pruneSteps: steps => steps,
      itemProblems: () => [],
      characterSheet: () => undefined,
      monsterHpMax: id => compendium.creatures.find(c => c.id === id)?.hp.average,
      creature: id => compendium.creatures.find(c => c.id === id),
      item,
      spell: id => compendium.spells.find(s => s.id === id),
    });
    session.connect(ANA);
    expect(applied(session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Campo', width: 20, height: 20 } }))).toBe(true);
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    expect(applied(session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Caster', position: { x: 500, y: 500 }, size: 'medium', monsterId, ownerIds: [ANA.playerId] } }))).toBe(true);
    const tokenId = Object.values(session.state.tokens).find(t => t.name === 'Caster')?.id ?? '';
    const token = () => {
      const t = session.state.tokens[tokenId];
      if (!t) throw new Error('Missing token');
      return t;
    };
    const run = (action: Extract<Intent, { kind: 'npc.inventory' }>['data']['action']) => session.handle(GM.playerId, { kind: 'npc.inventory', data: { tokenId, expectedRevision: token().npcInventory?.revision ?? 0, action } });
    const equip = (itemId: string) => {
      expect(applied(run({ kind: 'add', itemId, quantity: 1 }))).toBe(true);
      const instanceId = token().npcInventory?.inventory.items.find(i => i.itemId === itemId)?.instanceId ?? '';
      expect(applied(run({ kind: 'update', instanceId, quantity: 1, equipped: true, attuned: false }))).toBe(true);
      return instanceId;
    };
    const armorId = equip('plate_armor');
    const shieldId = equip('shield');
    const select = (armorTrained: boolean) => run({ kind: 'armor.select', loadout: { armorId, shieldId, armorTrained, shieldTrained: false } });
    const cast = (playerId: string) => session.handle(playerId, { kind: 'monster.cast', data: { tokenId, spellId, ...(actionId ? { actionId } : {}) } });
    const blocked = () => npcArmorCastBlocked(session.blockOf(token()), token(), item);
    expect(blocked()).toBe(false);
    expect(applied(select(false))).toBe(true);
    expect(blocked()).toBe(true);
    expect(npcDefenseView(compendium, token())?.armorCastBlocked).toBe(true);
    const spent = token().uses.spent;
    const chatCount = session.state.chat.length;
    for (const playerId of [GM.playerId, ANA.playerId]) {
      expect(cast(playerId).result).toMatchObject({ status: 'rejected', code: 'rule_violation', message: 'Armadura sem treinamento impede conjuração' });
      expect(token().uses.spent).toEqual(spent);
      expect(session.state.chat).toHaveLength(chatCount);
    }
    expect(applied(select(true))).toBe(true);
    // Untrained shield by itself does not prohibit casting.
    expect(blocked()).toBe(false);
    expect(npcDefenseView(compendium, token())?.armorCastBlocked).toBe(false);
    expect(applied(cast(ANA.playerId))).toBe(true);
    expect(session.state.chat.findLast(e => e.kind === 'spell_cast')).toMatchObject({ tokenId });
    expect(applied(select(false))).toBe(true);
    expect(applied(run({ kind: 'update', instanceId: armorId, quantity: 1, equipped: false, attuned: false }))).toBe(true);
    expect(blocked()).toBe(false);
    expect(npcDefenseView(compendium, token())?.armorCastBlocked).toBe(false);
    expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  });
});