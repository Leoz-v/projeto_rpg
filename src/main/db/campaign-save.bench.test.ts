import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seededRng } from 'rules-engine';
import { expect, it } from 'vitest';
import { defaultMapFog, defaultMapLighting, type SessionState } from '../../shared/protocol';
import { makeToken } from '../../shared/protocol/test-fixtures';
import { HostSession } from '../session';
import { CampaignDb } from './campaign-db';

const MAPS = 50;
const TOKENS_PER_MAP = 40;
const CHARACTERS = 300;
const CHAT = 10_000;
const WARMUP = 20;
const SAMPLES = 100;

function largeCampaign(gm: string): SessionState {
  const maps = Array.from({ length: MAPS }, (_, i) => ({
    id: randomUUID(), name: `Mapa ${i}`, width: 60, height: 40, background: null,
    cellPx: null, scene3d: null, fog: defaultMapFog(60, 40), walls: [], lighting: defaultMapLighting(),
    lights: [], propLightOverrides: {}, traps: [], pins: [],
  }));
  const tokens = maps.flatMap((map) => Array.from({ length: TOKENS_PER_MAP }, (_, i) => makeToken({
    id: randomUUID(), mapId: map.id, position: { x: i * 100, y: 0 },
  })));
  const characters = Array.from({ length: CHARACTERS }, (_, i): SessionState['characters'][string] => ({
    id: randomUUID(), ownerId: gm, name: `Personagem ${i}`, baseScores: null, rolledScores: null, steps: [],
    inventory: { currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] },
    hp: { damage: 0, temp: 0 }, adjustments: [], conditions: { active: [], exhaustion: 0 },
    deathSaves: { successes: 0, failures: 0, stable: false, dead: false }, concentration: null,
    hitDiceSpent: {}, spellSlotsSpent: { byLevel: {}, pact: 0 }, resourcesSpent: {}, inspiration: null,
    marks: {}, heroicInspiration: false, form: null, portrait: null, crafting: [],
  }));
  return {
    campaign: { id: randomUUID(), name: 'Campanha de desempenho' },
    players: { [gm]: { displayName: 'Mestre', role: 'gm', connected: true } },
    maps: Object.fromEntries(maps.map((map) => [map.id, map])),
    activeMapId: maps[0]?.id ?? null,
    tokens: Object.fromEntries(tokens.map((token) => [token.id, token])),
    characters: Object.fromEntries(characters.map((character) => [character.id, character])),
    chat: Array.from({ length: CHAT }, (_, i) => ({ kind: 'message', id: randomUUID(), at: i, authorId: gm, text: `Mensagem ${i}` })),
    proposals: {}, pendingSaves: {}, pendingAttacks: {}, pendingInspirations: {}, pendingZeroHp: {}, templates: {}, targets: {},
    combat: null, rest: null, travel: null,
  };
}

// Sem limite de tempo por movimento: a medição não é um gate dependente de hardware.
it.skipIf(process.env['VTT_BENCH_CAMPAIGN_SAVE'] !== '1')('measures full and incremental save on the same token movement', () => {
  const playerId = randomUUID();
  const restored = largeCampaign(playerId);
  const [tokenId] = Object.keys(restored.tokens);
  if (!tokenId) throw new Error('missing token fixture');
  const dir = mkdtempSync(join(tmpdir(), 'vtt-bench-save-'));
  const stats = (values: number[]): string => {
    values.sort((a, b) => a - b);
    return `p50 ${values[Math.ceil(values.length * 0.50) - 1]?.toFixed(3)} ms, p95 ${values[Math.ceil(values.length * 0.95) - 1]?.toFixed(3)} ms`;
  };
  try {
    for (const mode of ['full', 'incremental'] as const) {
      const db = CampaignDb.create(join(dir, `${mode}.db`), restored.campaign, 0);
      try {
        const session = new HostSession(restored.campaign, { playerId, displayName: 'Mestre' }, {
          rng: seededRng(3), now: Date.now, newId: randomUUID, monsterExists: () => false,
          assetExists: () => false, pruneSteps: (steps) => steps, itemProblems: () => [],
          characterSheet: () => undefined, monsterHpMax: () => undefined,
          creature: () => undefined, item: () => undefined, spell: () => undefined,
        }, restored);
        db.save(session.state);
        const saves: number[] = [];
        const totals: number[] = [];
        for (let i = 0; i < WARMUP + SAMPLES; i++) {
          const start = performance.now();
          const { change } = session.handle(playerId, { kind: 'token.move', data: { tokenId, to: { x: (i % 2) * 100, y: 100 }, mode: 'walk' } });
          if (!change) throw new Error('movement was not committed');
          const beforeSave = performance.now();
          db.save(session.state, mode === 'incremental' ? change.ops : undefined);
          const end = performance.now();
          if (i >= WARMUP) {
            saves.push(end - beforeSave);
            totals.push(end - start);
          }
        }
        expect(db.load().tokens[tokenId]?.position).toEqual({ x: 100, y: 100 });
        console.info(`${mode}: save ${stats(saves)}; movement + save ${stats(totals)}`);
      } finally {
        db.close();
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
