import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadSrdCompendium } from 'rules-engine';
import { CharacterSchema, SpellSchema } from 'rules-engine/schemas';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import { characterSheet } from '../character-sheet';
import { HostSession } from './executor';
import { contentReferenceProblem } from './content';
import { SessionStateSchema, type SessionCharacter } from '../../shared/protocol';

const base = loadSrdCompendium();
const magicMissile = base.spells.find(s => s.id === 'magic_missile')!;
const material = base.items.find(item => item.id === 'candle')!;
const spell = SpellSchema.parse({ ...magicMissile, components: { ...magicMissile.components, material: 'Uma vela' },
  materialRequirements: [{ itemId: material.id, consumed: true, quantity: 2 }] });
const compendium = { ...base, spells: base.spells.map(s => s.id === spell.id ? spell :
  ['light', 'detect_magic', 'fireball'].includes(s.id) ? SpellSchema.parse({ ...s, components: { ...s.components, material: 'Velas' }, materialRequirements: spell.materialRequirements }) : s),
  creatures: base.creatures.map(c => c.id === 'mage' ? { ...c, actions: c.actions.map(action =>
    action.kind === 'spellcasting' ? { ...action, description: 'The mage casts spells.' } : action) } : c) };
function table() {
  const GM = { playerId: randomUUID(), displayName: 'Mestre' };
  const ANA = { playerId: randomUUID(), displayName: 'Ana' };
  const session = new HostSession({ id: randomUUID(), name: 'Mina' }, GM, {
    rng: { roll: () => 1 }, now: () => 1763769600000, newId: randomUUID,
    monsterExists: id => compendium.creatures.some(c => c.id === id), assetExists: () => false, pruneSteps: s => s,
    itemProblems: () => [], characterSheet: c => characterSheet(c, compendium).sheet ?? undefined,
    monsterHpMax: id => compendium.creatures.find(c => c.id === id)?.hp.average,
    creature: id => compendium.creatures.find(c => c.id === id),
    item: id => compendium.items.find(item => item.id === id), spell: id => compendium.spells.find(s => s.id === id),
  });
  session.connect(ANA);
  session.handle(ANA.playerId, { kind: 'character.create', data: { name: 'Elaria' } });
  const id = Object.keys(session.state.characters)[0]!;
  const fixture = wizard as unknown as { character: { baseScores: SessionCharacter['baseScores']; steps: unknown } };
  session.handle(ANA.playerId, { kind: 'character.update', data: { characterId: id, baseScores: fixture.character.baseScores ?? undefined, steps: CharacterSchema.shape.steps.parse(fixture.character.steps) } });
  const character = () => session.state.characters[id]!;
  const cast = (spellId = spell.id, using: 'free' | 'ritual' | { slot: { level: number } } = { slot: { level: 1 } }) => session.handle(ANA.playerId, { kind: 'spell.cast', data: { characterId: id, spellId, using } });
  const add = () => session.handle(ANA.playerId, { kind: 'inventory.add', data: { characterId: id, itemId: material.id, quantity: 3 } });
  const npc = () => {
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Mapa', width: 20, height: 20 } });
    const mapId = Object.keys(session.state.maps)[0]!;
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Mago', position: { x: 500, y: 500 }, size: 'medium', monsterId: 'mage' } });
    const tokenId = Object.keys(session.state.tokens)[0]!;
    return {
      token: () => session.state.tokens[tokenId]!,
      cast: () => session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId, spellId: 'fireball' } }),
      add: () => session.handle(GM.playerId, { kind: 'npc.inventory', data: { tokenId, expectedRevision: 0, action: { kind: 'add', itemId: material.id, quantity: 3 } } }),
    };
  };
  return { session, character, cast, add, npc };
}
describe('conjuração com material físico', () => {
  it('mostra estoque, recusa conjuração sem suprimento; gasta unidades e espaço atomicamente quando disponível', () => {
    const t = table();
    const old = t.character();
    expect(t.cast().result.status).toBe('rejected');
    expect(t.character()).toEqual(old);
    expect(t.add().result.status).toBe('applied');
    const view = characterSheet(t.character(), compendium);
    expect(view.spellDetails?.[spell.id]?.materialSupplies?.[0]).toMatchObject({ available: 3, quantity: 2, consumed: true });
    expect(t.cast().result.status).toBe('applied');
    expect(t.character().inventory.items.find(item => item.itemId === material.id)?.quantity).toBe(1);
    expect(t.character().spellSlotsSpent.byLevel[1]).toBe(1);
    const after = t.character();
    expect(t.cast().result.status).toBe('rejected');
    expect(t.character()).toEqual(after);
    expect(SessionStateSchema.safeParse(t.session.state).success).toBe(true);
  });
  it('ritual e truque consomem mesmo sem espaço; NPC gasta material e uso em uma transação', () => {
    for (const [id, route] of [['light', 'free'], ['detect_magic', 'ritual']] as const) {
      const t = table();
      expect(t.cast(id, route).result.status).toBe('rejected');
      expect(t.add().result.status).toBe('applied');
      expect(t.cast(id, route).result.status).toBe('applied');
      expect(t.character().inventory.items.find(item => item.itemId === material.id)?.quantity).toBe(1);
      expect(t.character().spellSlotsSpent.byLevel).toEqual({});
    }
    const t = table();
    const npc = t.npc();
    const old = npc.token();
    expect(npc.cast().result.status).toBe('rejected');
    expect(npc.token()).toEqual(old);
    expect(npc.add().result.status).toBe('applied');
    expect(npc.cast().result.status).toBe('applied');
    expect(npc.token().npcInventory).toMatchObject({ revision: 2, inventory: { items: [{ quantity: 1, itemId: material.id }] } });
    const after = npc.token();
    expect(npc.cast().result.status).toBe('rejected');
    expect(npc.token()).toEqual(after);
  });
  it('valida referências de materiais ao publicar', () => {
    expect(contentReferenceProblem(compendium, { kind: 'spell', definition: spell })).toBeUndefined();
    expect(contentReferenceProblem(compendium, { kind: 'spell', definition: { ...spell, materialRequirements: [{ itemId: 'missing', quantity: 1, costGp: 0, consumed: true }] } })).toContain('inexistente');
  });
});
