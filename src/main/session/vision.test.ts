import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSrdCompendium, seededRng } from 'rules-engine';
import { CharacterSchema } from 'rules-engine/schemas';
import { describe, expect, it } from 'vitest';
import elfWizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import humanCleric from '../../../packages/rules-engine/tests/fixtures/human-cleric-5.json';
import { characterSheet } from '../character-sheet';
import {
  applyPatch,
  decodeFogBits,
  extractPropLightsFrom3dMapDocument,
  hasAnyFogBit,
  hasLineOfSight2D,
  resolveActiveLightSources,
  type Intent,
  type SessionState,
  SessionStateSchema,
  WORLD_UNITS_PER_CELL,
} from '../../shared/protocol';
import { HostSession } from './executor';
import { createSessionVisionResolver, resolveAllTokenVisionProfiles } from './vision';
import { previewMapForToken } from './visibility';

const compendium = loadSrdCompendium();
const CAMPAIGN = { id: randomUUID(), name: 'Visao D&D' };
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const BRUNO = { playerId: randomUUID(), displayName: 'Bruno' };
const SEWER_SHA = 'e'.repeat(64);

function makeDeps(sewerDoc?: unknown) {
  return {
    rng: seededRng(1),
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id: string) => compendium.creatures.some((c) => c.id === id),
    pruneSteps: (steps: never[]) => steps,
    itemProblems: () => [],
    characterSheet: (c: Parameters<typeof characterSheet>[0]) => characterSheet(c, compendium).sheet ?? undefined,
    monsterHpMax: (id: string) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id: string) => compendium.creatures.find((c) => c.id === id),
    item: (id: string) => compendium.items.find((i) => i.id === id),
    spell: (id: string) => compendium.spells.find((s) => s.id === id),
    assetExists: (sha: string) => sha === SEWER_SHA && sewerDoc !== undefined,
    readAsset: (sha: string) => (sha === SEWER_SHA && sewerDoc !== undefined ? Buffer.from(JSON.stringify(sewerDoc), 'utf8') : undefined),
  };
}

function setup(sewerDoc?: unknown): HostSession {
  const deps = makeDeps(sewerDoc);
  const session = new HostSession(CAMPAIGN, GM, {
    ...deps,
    pruneSteps: (steps) => steps,
  });
  session.connect(ANA);
  session.connect(BRUNO);
  return session;
}

/** Aplica uma intenção e garante que `applyPatch(prevView, patch.ops)` resulta exatamente em `session.viewFor(playerId)`. */
function applyAndCheckViews(session: HostSession, actorId: string, intent: Intent, views: Record<string, SessionState>): void {
  const outcome = session.handle(actorId, intent);
  expect(outcome.result.status).toBe('applied');
  expect(SessionStateSchema.safeParse(session.state).success).toBe(true);
  if (!outcome.change) return;
  for (const playerId of Object.keys(views)) {
    const prev = views[playerId];
    if (!prev) continue;
    const patch = session.patchFor(outcome.change, playerId);
    const next = applyPatch(prev, patch.ops);
    expect(next).toEqual(session.viewFor(playerId));
    views[playerId] = next;
  }
}

function createCharacterFromFixture(
  session: HostSession,
  ownerId: string,
  fixture: unknown,
  views: Record<string, SessionState>,
): string {
  const parsed = CharacterSchema.parse(fixture);
  applyAndCheckViews(session, GM.playerId, { kind: 'character.create', data: { name: parsed.name, ownerId } }, views);
  const created = Object.values(session.state.characters).find((c) => c.ownerId === ownerId && c.name === parsed.name);
  if (!created) throw new Error('Expected created character');
  applyAndCheckViews(
    session,
    GM.playerId,
    { kind: 'character.update', data: { characterId: created.id, baseScores: parsed.baseScores, steps: parsed.steps } },
    views,
  );
  return created.id;
}

describe('HostSession: sheet-driven occluded vision and lighting', () => {
  it('blocks foreign tokens behind walls/closed doors and expands visibility + explored memory when door opens', () => {
    const session = setup();
    const views: Record<string, SessionState> = {
      [GM.playerId]: session.viewFor(GM.playerId),
      [ANA.playerId]: session.viewFor(ANA.playerId),
    };

    applyAndCheckViews(session, GM.playerId, { kind: 'map.create', data: { name: 'Forte', width: 12, height: 10 } }, views);
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    applyAndCheckViews(session, GM.playerId, { kind: 'fog.config', data: { mapId, autoEnabled: true, visionFeet: 60, rememberExplored: true } }, views);
    applyAndCheckViews(
      session,
      GM.playerId,
      {
        kind: 'wall.add',
        data: {
          mapId,
          walls: [
            { x1: 5, y1: 0, x2: 5, y2: 4, kind: 'wall' },
            { x1: 5, y1: 4, x2: 5, y2: 6, kind: 'door', open: false },
            { x1: 5, y1: 6, x2: 5, y2: 10, kind: 'wall' },
          ],
        },
      },
      views,
    );
    const doorId = session.state.maps[mapId]?.walls.find((w) => w.kind === 'door')?.id ?? '';

    const mirielId = createCharacterFromFixture(session, ANA.playerId, humanCleric.character, views);
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.create', data: { mapId, name: 'Miriel', characterId: mirielId, position: { x: 2 * WORLD_UNITS_PER_CELL, y: 4 * WORLD_UNITS_PER_CELL }, size: 'medium', ownerIds: [ANA.playerId] } },
      views,
    );
    const guardCharacterId = createCharacterFromFixture(session, BRUNO.playerId, elfWizard.character, views);
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.create', data: { mapId, name: 'Sentinela', characterId: guardCharacterId, position: { x: 7 * WORLD_UNITS_PER_CELL, y: 4 * WORLD_UNITS_PER_CELL }, size: 'medium' } },
      views,
    );
    const guardId = Object.values(session.state.tokens).find((t) => t.name === 'Sentinela')?.id ?? '';

    applyAndCheckViews(session, GM.playerId, {
      kind: 'light.add',
      data: {
        mapId,
        light: {
          name: 'Tocha da Sentinela',
          kind: 'light',
          brightFeet: 20,
          dimFeet: 20,
          attach: { kind: 'token', tokenId: guardId },
          spell: { tokenId: guardId, spellId: 'light' },
        },
      },
    }, views);
    const lightId = session.state.maps[mapId]?.lights[0]?.id ?? '';
    const checkAnonymousLight = (x: number) => {
      const playerView = session.viewFor(ANA.playerId);
      const map = playerView.maps[mapId];
      const original = session.state.maps[mapId];
      if (!map || !original) throw new Error('Expected player and host maps');
      const light = map.lights[0];
      expect(playerView.tokens[guardId]).toBeUndefined();
      expect(light).toMatchObject({
        id: lightId, name: 'Luz', ownerId: null, attach: { kind: 'point', x, y: 4.5 },
      });
      expect(light?.spell).toBeUndefined();
      expect(light?.itemInstanceId).toBeUndefined();
      expect(JSON.stringify(map.lights)).not.toContain(guardId);
      expect(SessionStateSchema.safeParse(playerView).success).toBe(true);
      expect(resolveActiveLightSources(map, Object.values(playerView.tokens))).toEqual(
        resolveActiveLightSources(original, Object.values(session.state.tokens)),
      );
    };
    checkAnonymousLight(7.5);
    expect(session.viewFor(GM.playerId).maps[mapId]?.lights[0]?.attach).toEqual({ kind: 'token', tokenId: guardId });

    // Door closed -> Guard at 25 ft behind door is hidden and eastern half is unexplored
    expect(views[ANA.playerId]?.tokens[guardId]).toBeUndefined();
    const denied = session.handle(ANA.playerId, { kind: 'token.target', data: { tokenIds: [guardId] } });
    expect(denied.result).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(session.state.targets[ANA.playerId]).toBeUndefined();
    const save: Intent = { kind: 'save.force', data: { source: { custom: { name: 'Teste', ability: 'dex', dc: 10, damage: [], onSuccess: 'none' } }, targetTokenIds: [guardId], visibility: 'public' } };
    const beforeSave = session.state;
    expect(session.handle(ANA.playerId, save).result).toMatchObject({ status: 'rejected', code: 'not_allowed' });
    expect(session.state).toEqual(beforeSave);
    const exploredBefore = decodeFogBits(session.state.maps[mapId]?.fog.explored[ANA.playerId] ?? '', 12, 10);
    expect((exploredBefore[Math.floor((4 * 12 + 7) / 8)] ?? 0) & (1 << ((4 * 12 + 7) & 7))).toBe(0);

    // Open the door -> Guard immediately arrives via patch and explored memory expands past x=5
    applyAndCheckViews(session, GM.playerId, { kind: 'door.toggle', data: { mapId, wallId: doorId } }, views);
    expect(views[ANA.playerId]?.tokens[guardId]).toBeDefined();
    expect(views[ANA.playerId]?.maps[mapId]?.lights[0]).toEqual(session.state.maps[mapId]?.lights[0]);
    const exploredAfter = decodeFogBits(session.state.maps[mapId]?.fog.explored[ANA.playerId] ?? '', 12, 10);
    expect((exploredAfter[Math.floor((4 * 12 + 7) / 8)] ?? 0) & (1 << ((4 * 12 + 7) & 7))).not.toBe(0);
    applyAndCheckViews(session, ANA.playerId, { kind: 'token.target', data: { tokenIds: [guardId] } }, views);
    expect(session.state.targets[ANA.playerId]).toEqual([guardId]);
    applyAndCheckViews(session, GM.playerId, { kind: 'door.toggle', data: { mapId, wallId: doorId } }, views);
    expect(session.state.targets[ANA.playerId]).toBeUndefined();
    const hero = Object.values(session.state.tokens).find((t) => t.characterId === mirielId);
    if (!hero) throw new Error('Expected Miriel token');
    const heroId = hero.id;
    const rememberedPreview = previewMapForToken(session.state, heroId, createSessionVisionResolver(session.deps));
    expect(rememberedPreview?.map.fog.explored).toEqual(views[ANA.playerId]?.maps[mapId]?.fog.explored);
    const rememberedAfterClosing = decodeFogBits(rememberedPreview?.map.fog.explored[ANA.playerId] ?? '', 12, 10);
    expect((rememberedAfterClosing[Math.floor((4 * 12 + 7) / 8)] ?? 0) & (1 << ((4 * 12 + 7) & 7))).not.toBe(0);
    expect(rememberedPreview?.tokens.some((t) => t.id === guardId)).toBe(false);
    checkAnonymousLight(7.5);
    // A concealed carrier's movement updates its anonymous light without a token patch.
    applyAndCheckViews(session, GM.playerId, {
      kind: 'token.move', data: { tokenId: guardId, to: { x: 8 * WORLD_UNITS_PER_CELL, y: 4 * WORLD_UNITS_PER_CELL } },
    }, views);
    checkAnonymousLight(8.5);
    applyAndCheckViews(session, GM.playerId, { kind: 'light.toggle', data: { mapId, lightId } }, views);
    expect(views[ANA.playerId]?.maps[mapId]?.lights).toEqual([]);
    applyAndCheckViews(session, GM.playerId, { kind: 'light.toggle', data: { mapId, lightId } }, views);
    checkAnonymousLight(8.5);
    applyAndCheckViews(session, GM.playerId, { kind: 'token.hidden', data: { tokenId: guardId, hidden: true } }, views);
    expect(views[ANA.playerId]?.maps[mapId]?.lights).toEqual([]);
    expect(session.viewFor(GM.playerId).maps[mapId]?.lights[0]?.id).toBe(lightId);

    // A spell's caster may be concealed even when its attachment is visible.
    applyAndCheckViews(session, GM.playerId, { kind: 'light.remove', data: { mapId, lightId } }, views);
    const mirielToken = Object.values(session.state.tokens).find((t) => t.characterId === mirielId);
    if (!mirielToken) throw new Error('Expected Miriel token');
    const mirielTokenId = mirielToken.id;
    const point = { kind: 'point', x: 1, y: 1 } as const;
    const carried = { kind: 'token', tokenId: mirielTokenId } as const;
    applyAndCheckViews(session, GM.playerId, {
      kind: 'light.add',
      data: { mapId, light: {
        name: 'Escuridão da Sentinela', kind: 'darkness', darknessFeet: 5, spellLevel: 2,
        attach: point, spell: { tokenId: guardId, spellId: 'darkness' }, itemInstanceId: 'guard-focus',
      } },
    }, views);
    applyAndCheckViews(session, GM.playerId, {
      kind: 'light.add',
      data: { mapId, light: {
        name: 'Luz da Sentinela', kind: 'light', brightFeet: 20, dimFeet: 20,
        attach: carried, spell: { tokenId: guardId, spellId: 'light' }, itemInstanceId: 'guard-lantern',
      } },
    }, views);
    // Both spell link variants must redact the caster independently of the attachment.
    applyAndCheckViews(session, GM.playerId, {
      kind: 'light.add',
      data: { mapId, light: {
        name: 'Escuridão do personagem', kind: 'darkness', darknessFeet: 5, spellLevel: 2,
        attach: point, spell: { characterId: guardCharacterId, spellId: 'darkness' }, itemInstanceId: 'character-focus',
      } },
    }, views);
    applyAndCheckViews(session, GM.playerId, {
      kind: 'light.add',
      data: { mapId, light: {
        name: 'Luz do personagem', kind: 'light', brightFeet: 20, dimFeet: 20,
        attach: carried, spell: { characterId: guardCharacterId, spellId: 'light' }, itemInstanceId: 'character-lantern',
      } },
    }, views);
    const checkConcealedCaster = () => {
      const playerView = session.viewFor(ANA.playerId);
      const map = playerView.maps[mapId];
      const original = session.state.maps[mapId];
      if (!map || !original) throw new Error('Expected player and host maps');
      const [tokenDarkness, tokenLight, characterDarkness, characterLight] = original.lights;
      if (!tokenDarkness || !tokenLight || !characterDarkness || !characterLight) {
        throw new Error('Expected four original spell-linked lights');
      }
      expect(playerView.tokens[guardId]).toBeUndefined();
      expect(map.lights).toHaveLength(4);
      expect(map.lights[0]).toMatchObject({ id: tokenDarkness.id, name: 'Escuridão', ownerId: null, attach: point });
      expect(map.lights[1]).toMatchObject({ id: tokenLight.id, name: 'Luz', ownerId: null, attach: carried });
      expect(map.lights[2]).toMatchObject({ id: characterDarkness.id, name: 'Escuridão', ownerId: null, attach: point });
      expect(map.lights[3]).toMatchObject({ id: characterLight.id, name: 'Luz', ownerId: null, attach: carried });
      for (const light of map.lights) {
        expect(light.spell).toBeUndefined();
        expect(light.itemInstanceId).toBeUndefined();
      }
      expect(JSON.stringify(map.lights)).not.toContain(guardId);
      expect(JSON.stringify(map.lights)).not.toContain(guardCharacterId);
      expect(SessionStateSchema.safeParse(playerView).success).toBe(true);
      expect(resolveActiveLightSources(map, Object.values(playerView.tokens))).toEqual(
        resolveActiveLightSources(original, Object.values(session.state.tokens)),
      );
      expect(session.viewFor(GM.playerId).maps[mapId]?.lights).toEqual(original.lights);
    };
    checkConcealedCaster(); // Explicitly hidden caster.
    applyAndCheckViews(session, GM.playerId, { kind: 'token.hidden', data: { tokenId: guardId, hidden: false } }, views);
    checkConcealedCaster(); // Caster still behind the closed door.
    applyAndCheckViews(session, GM.playerId, { kind: 'door.toggle', data: { mapId, wallId: doorId } }, views);
    expect(views[ANA.playerId]?.tokens[guardId]).toBeDefined();
    expect(views[ANA.playerId]?.maps[mapId]?.lights).toEqual(session.state.maps[mapId]?.lights);
    applyAndCheckViews(session, GM.playerId, { kind: 'door.toggle', data: { mapId, wallId: doorId } }, views);
    checkConcealedCaster();
  });

  it('applies Human vs Elf Darkvision, carried Torches, Magical Darkness vs Devil Sight, and Daylight', () => {
    const session = setup();
    const views: Record<string, SessionState> = {
      [GM.playerId]: session.viewFor(GM.playerId),
      [ANA.playerId]: session.viewFor(ANA.playerId),
      [BRUNO.playerId]: session.viewFor(BRUNO.playerId),
    };

    applyAndCheckViews(session, GM.playerId, { kind: 'map.create', data: { name: 'Abismo', width: 30, height: 10 } }, views);
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    applyAndCheckViews(session, GM.playerId, { kind: 'lighting.config', data: { mapId, environment: 'interior', timeOfDay: 'night' } }, views);
    applyAndCheckViews(session, GM.playerId, { kind: 'fog.config', data: { mapId, autoEnabled: true, visionFeet: 60, rememberExplored: true } }, views);

    const mirielId = createCharacterFromFixture(session, ANA.playerId, humanCleric.character, views);
    const elariaId = createCharacterFromFixture(session, BRUNO.playerId, elfWizard.character, views);

    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.create', data: { mapId, name: 'Miriel', characterId: mirielId, position: { x: 2 * WORLD_UNITS_PER_CELL, y: 5 * WORLD_UNITS_PER_CELL }, size: 'medium', ownerIds: [ANA.playerId] } },
      views,
    );
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.create', data: { mapId, name: 'Elaria', characterId: elariaId, position: { x: 2 * WORLD_UNITS_PER_CELL, y: 6 * WORLD_UNITS_PER_CELL }, size: 'medium', ownerIds: [BRUNO.playerId] } },
      views,
    );
    // Target near (8, 5) = 30 ft east; Far target at (22, 5) = 100 ft east (> 60 ft Darkvision)
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.create', data: { mapId, name: 'Inimigo Perto', monsterId: 'goblin_warrior', position: { x: 8 * WORLD_UNITS_PER_CELL, y: 5 * WORLD_UNITS_PER_CELL }, size: 'medium' } },
      views,
    );
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.create', data: { mapId, name: 'Inimigo Longe', position: { x: 22 * WORLD_UNITS_PER_CELL, y: 5 * WORLD_UNITS_PER_CELL }, size: 'medium' } },
      views,
    );

    const mirielTokenId = Object.values(session.state.tokens).find((t) => t.name === 'Miriel')?.id ?? '';
    const elariaTokenId = Object.values(session.state.tokens).find((t) => t.name === 'Elaria')?.id ?? '';
    const nearId = Object.values(session.state.tokens).find((t) => t.name === 'Inimigo Perto')?.id ?? '';
    const farId = Object.values(session.state.tokens).find((t) => t.name === 'Inimigo Longe')?.id ?? '';

    // Total darkness: Human Ana has no sight (explores 0 cells), only hears nearby audible tokens imprecisely (`vision-5e`);
    // Elf Bruno sees near precisely (Darkvision 60 ft) but not far (100 ft).
    expect(views[ANA.playerId]?.tokens[nearId]?.detectionLevel).toBe('imprecise');
    expect(views[ANA.playerId]?.tokens[nearId]?.name).toBe('Desconhecido');
    applyAndCheckViews(session, GM.playerId, { kind: 'npc.biography', data: { tokenId: nearId, edits: [{ field: 'biography', expected: '', value: 'Segredo' }] } }, views);
    applyAndCheckViews(session, GM.playerId, { kind: 'npc.public_biography', data: { tokenId: nearId, expected: '', value: 'Vigia conhecido' } }, views);
    const look = { style: 'portrait', shape: 'square', frame: 'thin', color: '#336699', zoom: 120, offsetX: 0, offsetY: 0 } as const;
    applyAndCheckViews(session, GM.playerId, { kind: 'token.update', data: { tokenId: nearId, look } }, views);
    expect(views[BRUNO.playerId]?.tokens[nearId]?.look).toEqual(look);
    expect(views[ANA.playerId]?.tokens[nearId]?.look).toBeUndefined();
    expect(views[ANA.playerId]?.tokens[nearId]).not.toHaveProperty('miniature');
    expect(views[BRUNO.playerId]?.tokens[nearId]?.npcPublicBiography).toBe('Vigia conhecido');
    expect(views[BRUNO.playerId]?.tokens[nearId]?.npcBiography).toBeUndefined();
    expect(views[ANA.playerId]?.tokens[nearId]?.npcPublicBiography).toBeUndefined();
    expect(views[ANA.playerId]?.tokens[nearId]?.npcBiography).toBeUndefined();
    applyAndCheckViews(session, GM.playerId, { kind: 'npc.journal.create', data: { tokenId: nearId, entry: { title: 'Segredo', content: 'Privado', visibility: 'private' } } }, views);
    applyAndCheckViews(session, GM.playerId, { kind: 'npc.journal.create', data: { tokenId: nearId, entry: { title: 'Rumor', content: 'Partilhado', visibility: 'shared' } } }, views);
    const shared = session.state.tokens[nearId]?.npcJournal?.[0];
    if (!shared) throw new Error('Missing shared note');
    expect(views[BRUNO.playerId]?.tokens[nearId]?.npcJournal).toEqual([shared]);
    expect(views[ANA.playerId]?.tokens[nearId]?.npcJournal).toBeUndefined();
    applyAndCheckViews(session, GM.playerId, { kind: 'npc.journal.update', data: { tokenId: nearId, entryId: shared.id, expectedRevision: shared.revision, entry: { title: 'Rumor', content: 'Partilhado', visibility: 'private' } } }, views);
    expect(views[BRUNO.playerId]?.tokens[nearId]?.npcJournal).toEqual([]);
    expect(views[ANA.playerId]?.tokens[elariaTokenId]?.detectionLevel).toBe('imprecise');
    expect(hasAnyFogBit(decodeFogBits(session.state.maps[mapId]?.fog.explored[ANA.playerId] ?? '', 30, 10))).toBe(false);
    expect(views[BRUNO.playerId]?.tokens[nearId]?.name).toBe('Inimigo Perto');
    expect(views[BRUNO.playerId]?.tokens[farId]).toBeUndefined();

    const previewVision = createSessionVisionResolver(session.deps);
    for (const [playerId, tokenId] of [[ANA.playerId, mirielTokenId], [BRUNO.playerId, elariaTokenId]] as const) {
      const preview = previewMapForToken(session.state, tokenId, previewVision);
      expect(preview?.playerId).toBe(playerId);
      expect(preview?.map).toEqual(views[playerId]?.maps[mapId]);
      expect(Object.fromEntries((preview?.tokens ?? []).map((token) => [token.id, token]))).toEqual(views[playerId]?.tokens);
    }

    // Human lights a carried Torch (20 ft bright + 20 ft dim = 40 ft total): now Ana sees Inimigo Perto & Elaria precisely!
    applyAndCheckViews(
      session,
      ANA.playerId,
      {
        kind: 'light.add',
        data: {
          mapId,
          light: { name: 'Tocha', kind: 'light', brightFeet: 20, dimFeet: 20, attach: { kind: 'token', tokenId: mirielTokenId } },
        },
      },
      views,
    );
    expect(views[ANA.playerId]?.tokens[nearId]?.name).toBe('Inimigo Perto');
    expect(views[ANA.playerId]?.tokens[elariaTokenId]?.name).toBe('Elaria');

    applyAndCheckViews(session, ANA.playerId, { kind: 'token.target', data: { tokenIds: [nearId] } }, views);
    applyAndCheckViews(session, BRUNO.playerId, { kind: 'token.target', data: { tokenIds: [nearId] } }, views);

    // Cast Magical Darkness (level 2, 15 ft) centered at (8.5, 5.5) covering Inimigo Perto: both Ana (torch) and Bruno (Darkvision) lose sight!
    applyAndCheckViews(
      session,
      GM.playerId,
      {
        kind: 'light.add',
        data: {
          mapId,
          light: { name: 'Darkness', kind: 'darkness', darknessFeet: 15, spellLevel: 2, attach: { kind: 'point', x: 8.5, y: 5.5 } },
        },
      },
      views,
    );
    expect(views[ANA.playerId]?.tokens[nearId]?.detectionLevel).toBe('imprecise');
    expect(views[BRUNO.playerId]?.tokens[nearId]).toBeUndefined();

    // Ana still detects the target imprecisely; Bruno no longer detects it at all.
    expect(session.state.targets[ANA.playerId]).toEqual([nearId]);
    expect(session.state.targets[BRUNO.playerId]).toBeUndefined();
    const denied = session.handle(BRUNO.playerId, { kind: 'token.target', data: { tokenIds: [nearId] } });
    expect(denied.result).toMatchObject({ status: 'rejected', code: 'not_allowed' });

    // Grant Elaria Devil's Sight adjustment -> Elf now sees through Magical Darkness!
    applyAndCheckViews(
      session,
      GM.playerId,
      {
        kind: 'adjustment.add',
        data: {
          characterId: elariaId,
          name: 'Visao Diabolica',
          effects: [{ type: 'grant_sense', sense: 'darkvision', range: 120, magicalDarkness: true }],
        },
      },
      views,
    );
    expect(views[BRUNO.playerId]?.tokens[nearId]?.name).toBe('Inimigo Perto');
    expect(views[ANA.playerId]?.tokens[nearId]?.detectionLevel).toBe('imprecise');

    expect(session.state.targets[BRUNO.playerId]).toBeUndefined();
    applyAndCheckViews(session, BRUNO.playerId, { kind: 'token.target', data: { tokenIds: [nearId] } }, views);
    expect(session.state.targets[BRUNO.playerId]).toEqual([nearId]);

    // Cast level 3 Daylight overlapping Darkness -> Ana sees Inimigo Perto again!
    applyAndCheckViews(
      session,
      GM.playerId,
      {
        kind: 'light.add',
        data: {
          mapId,
          light: { name: 'Daylight', kind: 'light', brightFeet: 30, dimFeet: 30, spellLevel: 3, attach: { kind: 'point', x: 8.5, y: 5.5 } },
        },
      },
      views,
    );
    expect(views[ANA.playerId]?.tokens[nearId]).toBeDefined();
  });

  it('honors configurable sheet vision_range caps, Blinded condition, and Tremorsense through walls', () => {
    const session = setup();
    const views: Record<string, SessionState> = {
      [GM.playerId]: session.viewFor(GM.playerId),
      [ANA.playerId]: session.viewFor(ANA.playerId),
    };

    applyAndCheckViews(session, GM.playerId, { kind: 'map.create', data: { name: 'Planicie', width: 20, height: 10 } }, views);
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    applyAndCheckViews(session, GM.playerId, { kind: 'fog.config', data: { mapId, autoEnabled: true, visionFeet: 60, rememberExplored: true } }, views);

    const mirielId = createCharacterFromFixture(session, ANA.playerId, humanCleric.character, views);
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.create', data: { mapId, name: 'Miriel', characterId: mirielId, position: { x: 2 * WORLD_UNITS_PER_CELL, y: 5 * WORLD_UNITS_PER_CELL }, size: 'medium', ownerIds: [ANA.playerId] } },
      views,
    );
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.create', data: { mapId, name: 'Batedor', position: { x: 7 * WORLD_UNITS_PER_CELL, y: 5 * WORLD_UNITS_PER_CELL }, size: 'medium' } },
      views,
    );
    const scoutId = Object.values(session.state.tokens).find((t) => t.name === 'Batedor')?.id ?? '';
    expect(views[ANA.playerId]?.tokens[scoutId]).toBeDefined();

    // Cap normal sight to 15 ft -> Scout 25 ft away drops from precise sight to imprecise hearing ping
    applyAndCheckViews(
      session,
      GM.playerId,
      {
        kind: 'adjustment.add',
        data: { characterId: mirielId, name: 'Neblina densa', effects: [{ type: 'vision_range', mode: 'cap', range: 15 }] },
      },
      views,
    );
    expect(views[ANA.playerId]?.tokens[scoutId]?.detectionLevel).toBe('imprecise');
    expect(views[ANA.playerId]?.tokens[scoutId]?.name).toBe('Desconhecido');
    // A detecção imprecisa ainda é visível e pode ser marcada.
    applyAndCheckViews(session, ANA.playerId, { kind: 'token.target', data: { tokenIds: [scoutId] } }, views);
    expect(session.state.targets[ANA.playerId]).toEqual([scoutId]);

    // Raise cap to 60 ft -> Scout reappears; Blinded hides it again; removing Blinded brings it back
    applyAndCheckViews(
      session,
      GM.playerId,
      {
        kind: 'adjustment.add',
        data: { characterId: mirielId, name: 'Tremorsense', effects: [{ type: 'grant_sense', sense: 'tremorsense', range: 30 }] },
      },
      views,
    );
    expect(views[ANA.playerId]?.tokens[scoutId]).toBeDefined();

    // Put a wall right between Miriel and Scout (at x=4.5); Tremorsense still detects Scout behind the wall,
    // even when Blinded, without exploring cells behind x=4.5!
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'wall.add', data: { mapId, walls: [{ x1: 4.5, y1: 0, x2: 4.5, y2: 10, kind: 'wall' }] } },
      views,
    );
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'fog.memory.clear', data: { mapId } },
      views,
    );
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'condition.add', data: { target: { characterId: mirielId }, condition: 'blinded' } },
      views,
    );
    expect(views[ANA.playerId]?.tokens[scoutId]).toBeDefined();
    expect(hasAnyFogBit(decodeFogBits(session.state.maps[mapId]?.fog.explored[ANA.playerId] ?? '', 20, 10))).toBe(false);

    // Removing blinded restores normal exploration on the viewer's side of the wall only
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'condition.remove', data: { target: { characterId: mirielId }, condition: 'blinded' } },
      views,
    );
    const explored = decodeFogBits(session.state.maps[mapId]?.fog.explored[ANA.playerId] ?? '', 20, 10);
    expect((explored[Math.floor((5 * 20 + 2) / 8)] ?? 0) & (1 << ((5 * 20 + 2) & 7))).not.toBe(0);
    expect((explored[Math.floor((5 * 20 + 7) / 8)] ?? 0) & (1 << ((5 * 20 + 7) & 7))).toBe(0);
  });

  it('uses baked 3D map torches for visibility and hides tokens when a player extinguishes the torch at runtime', () => {
    const sewerDoc: unknown = JSON.parse(readFileSync(join(process.cwd(), 'maps', 'grand-undercity-sewers.vttmap.json'), 'utf8'));
    const propLights = extractPropLightsFrom3dMapDocument(sewerDoc);
    const session = setup(sewerDoc);
    const views: Record<string, SessionState> = {
      [GM.playerId]: session.viewFor(GM.playerId),
      [ANA.playerId]: session.viewFor(ANA.playerId),
    };

    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'map.create', data: { name: 'Esgotos', width: 72, height: 60, scene3d: SEWER_SHA } },
      views,
    );
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    const map = session.state.maps[mapId];
    if (!map) throw new Error('Expected sewer map');

    // Pick a surface torch that has clear LOS and no other baked prop light illuminating the target cell
    const chosenTorch = propLights.find((p) => {
      if (p.layer !== 'surface' || p.x < 4 || p.x > 68 || p.y < 4 || p.y > 56) return false;
      const obsX = Math.floor(p.x + 1) + 0.5;
      const obsY = Math.floor(p.y) + 0.5;
      const tgtX = Math.floor(p.x - 2) + 0.5;
      const tgtY = Math.floor(p.y) + 0.5;
      const tgtBlockedByOther = propLights.some(
        (other) =>
          other.id !== p.id &&
          Math.hypot(other.x - tgtX, other.y - tgtY) * 5 <= other.brightFeet + other.dimFeet + 5,
      );
      if (tgtBlockedByOther) return false;
      return (
        hasLineOfSight2D({ x: p.x, y: p.y }, { x: obsX, y: obsY }, map.walls) &&
        hasLineOfSight2D({ x: p.x, y: p.y }, { x: tgtX, y: tgtY }, map.walls) &&
        hasLineOfSight2D({ x: obsX, y: obsY }, { x: tgtX, y: tgtY }, map.walls)
      );
    });
    expect(chosenTorch).toBeDefined();
    if (!chosenTorch) return;

    applyAndCheckViews(session, GM.playerId, { kind: 'fog.config', data: { mapId, autoEnabled: true, visionFeet: 60, rememberExplored: true } }, views);

    const mirielId = createCharacterFromFixture(session, ANA.playerId, humanCleric.character, views);
    const obsCellX = Math.floor(chosenTorch.x + 1);
    const obsCellY = Math.floor(chosenTorch.y);
    const tgtCellX = Math.floor(chosenTorch.x - 2);
    const tgtCellY = Math.floor(chosenTorch.y);

    applyAndCheckViews(
      session,
      GM.playerId,
      {
        kind: 'token.create',
        data: { mapId, name: 'Miriel', characterId: mirielId, position: { x: obsCellX * WORLD_UNITS_PER_CELL, y: obsCellY * WORLD_UNITS_PER_CELL }, size: 'medium', ownerIds: [ANA.playerId] },
      },
      views,
    );
    applyAndCheckViews(
      session,
      GM.playerId,
      {
        kind: 'token.create',
        data: { mapId, name: 'Rato', position: { x: tgtCellX * WORLD_UNITS_PER_CELL, y: tgtCellY * WORLD_UNITS_PER_CELL }, size: 'medium' },
      },
      views,
    );
    const ratId = Object.values(session.state.tokens).find((t) => t.name === 'Rato')?.id ?? '';

    // Miriel has NO darkvision and no carried light, yet sees Rato thanks to the baked 3D torch
    expect(views[ANA.playerId]?.tokens[ratId]).toBeDefined();

    // Extinguish that 3D torch at runtime without editing scene3d -> Rato plunges into darkness (loses precise sight; becomes imprecise ping, and disappears if inaudible)
    applyAndCheckViews(
      session,
      ANA.playerId,
      { kind: 'map_prop_light.set', data: { mapId, propLightId: chosenTorch.id, state: 'off' } },
      views,
    );
    expect(session.state.maps[mapId]?.scene3d).toBe(SEWER_SHA);
    expect(views[ANA.playerId]?.tokens[ratId]?.detectionLevel).toBe('imprecise');
    expect(views[ANA.playerId]?.tokens[ratId]?.name).toBe('Desconhecido');
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.visionStatus', data: { tokenId: ratId, status: 'inaudible', active: true } },
      views,
    );
    expect(views[ANA.playerId]?.tokens[ratId]).toBeUndefined();
  });

  it('supports vision-5e HUD visionMode switching, inaudible/ethereal statuses, Combat Tracker precise filter, and Spectator Mode', () => {
    const session = setup();
    const views: Record<string, SessionState> = {
      [GM.playerId]: session.viewFor(GM.playerId),
      [ANA.playerId]: session.viewFor(ANA.playerId),
      [BRUNO.playerId]: session.viewFor(BRUNO.playerId),
    };
    applyAndCheckViews(session, GM.playerId, { kind: 'map.create', data: { name: 'Arena', width: 30, height: 10 } }, views);
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    applyAndCheckViews(session, GM.playerId, { kind: 'fog.config', data: { mapId, autoEnabled: true } }, views);
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'lighting.config', data: { mapId, environment: 'exterior', timeOfDay: 'day' } },
      views,
    );
    const mirielId = createCharacterFromFixture(session, ANA.playerId, humanCleric.character, views);
    const elariaId = createCharacterFromFixture(session, BRUNO.playerId, elfWizard.character, views);

    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.create', data: { mapId, name: 'Miriel', characterId: mirielId, position: { x: 200, y: 500 }, size: 'medium' } },
      views,
    );
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.create', data: { mapId, name: 'Elaria', characterId: elariaId, position: { x: 1500, y: 600 }, size: 'medium' } },
      views,
    );
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.create', data: { mapId, name: 'Goblin', position: { x: 1800, y: 600 }, size: 'medium' } },
      views,
    );

    const mirielTokenId = Object.values(session.state.tokens).find((t) => t.name === 'Miriel')?.id ?? '';
    const elariaTokenId = Object.values(session.state.tokens).find((t) => t.name === 'Elaria')?.id ?? '';
    const goblinId = Object.values(session.state.tokens).find((t) => t.name === 'Goblin')?.id ?? '';

    // Grant Blindsight + Darkvision to Elaria and let Bruno switch visionMode via token.visionMode
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'adjustment.add', data: { characterId: elariaId, name: 'Blindsight', effects: [{ type: 'grant_sense', sense: 'blindsight', range: 30 }] } },
      views,
    );
    applyAndCheckViews(
      session,
      BRUNO.playerId,
      { kind: 'token.visionMode', data: { tokenId: elariaTokenId, visionMode: 'blindsight' } },
      views,
    );
    expect(session.state.tokens[elariaTokenId]?.visionMode).toBe('blindsight');

    // Non-owner Ana cannot switch Elaria's visionMode
    const denied = session.handle(ANA.playerId, {
      kind: 'token.visionMode',
      data: { tokenId: elariaTokenId, visionMode: 'darkvision' },
    });
    expect(denied.result.status).toBe('rejected');

    // Spectator Mode: put a wall at x=6 between Miriel (x=2) and Goblin (x=18) / Elaria (x=15).
    // When Miriel dies, Spectator Mode lets Ana see Goblin via Elaria!
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'wall.add', data: { mapId, walls: [{ x1: 6, y1: 0, x2: 6, y2: 10, kind: 'wall' }] } },
      views,
    );
    expect(views[ANA.playerId]?.tokens[goblinId]).toBeUndefined();
    expect(views[BRUNO.playerId]?.tokens[goblinId]?.name).toBe('Goblin');

    // Miriel becomes dead -> Spectator Mode activates for Ana -> Ana sees Goblin via Elaria!
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'token.dead', data: { tokenId: mirielTokenId, dead: true } },
      views,
    );
    expect(views[ANA.playerId]?.tokens[goblinId]?.name).toBe('Goblin');

    // Disabling Spectator Mode on the map removes shared ally vision for Ana
    applyAndCheckViews(
      session,
      GM.playerId,
      { kind: 'fog.config', data: { mapId, spectatorMode: false } },
      views,
    );
    expect(views[ANA.playerId]?.tokens[goblinId]).toBeUndefined();
  });

  it('resolves character, monster, and fallback tokenVisionProfiles for IPC consumers', () => {
    const monsterWithSenses = compendium.creatures.find((c) =>
      [...c.effects, ...c.traits.flatMap((t) => t.effects)].some((e) => e.type === 'grant_sense'),
    );
    expect(monsterWithSenses).toBeDefined();
    if (!monsterWithSenses) return;

    const session = setup();
    session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Arena', width: 10, height: 10 } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    const views: Record<string, SessionState> = { [GM.playerId]: session.viewFor(GM.playerId) };
    const elariaId = createCharacterFromFixture(session, BRUNO.playerId, elfWizard.character, views);

    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Elaria', characterId: elariaId, position: { x: 0, y: 0 }, size: 'medium', ownerIds: [BRUNO.playerId] } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: monsterWithSenses.name, monsterId: monsterWithSenses.id, position: { x: WORLD_UNITS_PER_CELL, y: 0 }, size: monsterWithSenses.size[0] ?? 'medium' } });
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name: 'Caixa', position: { x: 2 * WORLD_UNITS_PER_CELL, y: 0 }, size: 'medium' } });

    const elariaTokenId = Object.values(session.state.tokens).find((t) => t.name === 'Elaria')?.id ?? '';
    const monsterTokenId = Object.values(session.state.tokens).find((t) => t.monsterId === monsterWithSenses.id)?.id ?? '';
    const fallbackTokenId = Object.values(session.state.tokens).find((t) => t.name === 'Caixa')?.id ?? '';

    const profiles = resolveAllTokenVisionProfiles(session.state, session.deps);
    expect(profiles[elariaTokenId]?.darkvisionFeet).toBe(60);
    expect(profiles[fallbackTokenId]?.normalRangeFeet).toBe(session.state.maps[mapId]?.fog.visionFeet);

    const mp = profiles[monsterTokenId];
    expect(mp).toBeDefined();
    const hasSpecialSense = (mp?.darkvisionFeet ?? 0) > 0 || (mp?.blindsightFeet ?? 0) > 0 || (mp?.tremorsenseFeet ?? 0) > 0 || (mp?.truesightFeet ?? 0) > 0;
    expect(hasSpecialSense).toBe(true);
  });
});
