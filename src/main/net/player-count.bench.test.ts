import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSrdCompendium, seededRng } from 'rules-engine';
import { expect, it } from 'vitest';
import wizard from '../../../packages/rules-engine/tests/fixtures/elf-wizard-7.json';
import type { Intent } from '../../shared/protocol';
import { characterSheet } from '../character-sheet';
import { HostSession } from '../session';
import { planStateTransfer } from './state-transfer';

const MONSTERS = 40;
const WARMUP = 10;
const SAMPLES = 60;
const SCENE = 'a'.repeat(64);

/**
 * Trabalho do Host por jogada, conforme o número de jogadores: aplica um
 * movimento, filtra a visão de cada um e prepara as mensagens (nota 0273).
 * Não mede a rede. Sem limite de tempo: não é um gate dependente de hardware.
 */
it.skipIf(process.env['VTT_BENCH_PLAYERS'] !== '1')('measures one movement by number of players', () => {
  const compendium = loadSrdCompendium();
  const scene = readFileSync(join(process.cwd(), 'maps', 'grand-undercity-sewers.vttmap.json'));
  const { baseScores, steps } = wizard.character as Pick<Extract<Intent, { kind: 'character.update' }>['data'], 'baseScores' | 'steps'>;
  for (const count of [1, 4, 8, 12, 16, 20]) {
    const gm = randomUUID();
    const session = new HostSession({ id: randomUUID(), name: 'Medição' }, { playerId: gm, displayName: 'Mestre' }, {
      rng: seededRng(1), now: Date.now, newId: randomUUID, monsterExists: () => true, assetExists: () => true, readAsset: (sha) => (sha === SCENE ? scene : undefined),
      pruneSteps: (value) => value, itemProblems: () => [], characterSheet: (c) => characterSheet(c, compendium).sheet ?? undefined,
      monsterHpMax: () => 7, creature: (id) => compendium.creatures.find((c) => c.id === id), item: (id) => compendium.items.find((i) => i.id === id), spell: (id) => compendium.spells.find((s) => s.id === id),
    });
    const act = (intent: Intent) => {
      const outcome = session.handle(gm, intent);
      expect(outcome.result).toMatchObject({ status: 'applied' });
      return outcome.change;
    };
    const players = Array.from({ length: count }, (_, i) => ({ playerId: randomUUID(), displayName: `Jogador ${i}` }));
    for (const player of players) session.connect(player);
    act({ kind: 'map.create', data: { name: 'Esgotos', width: 72, height: 60, scene3d: SCENE } });
    const mapId = Object.keys(session.state.maps)[0] ?? '';
    act({ kind: 'fog.config', data: { mapId, autoEnabled: true, visionFeet: 60, rememberExplored: true } });
    players.forEach(({ playerId }, i) => {
      act({ kind: 'character.create', data: { name: `Herói ${i}`, ownerId: playerId } });
      const characterId = Object.keys(session.state.characters).at(-1) ?? '';
      act({ kind: 'character.update', data: { characterId, baseScores, steps } });
      act({ kind: 'token.create', data: { mapId, name: `Herói ${i}`, size: 'medium', characterId, position: { x: (30 + (i % 5)) * 100, y: (25 + Math.floor(i / 5)) * 100 } } });
    });
    const hero = Object.keys(session.state.tokens)[0] ?? '';
    for (let i = 0; i < MONSTERS; i++) act({ kind: 'token.create', data: { mapId, name: `Goblin ${i}`, size: 'small', monsterId: 'goblin_warrior', position: { x: (26 + (i % 10) * 2) * 100, y: (20 + Math.floor(i / 10) * 4) * 100 } } });

    const times: number[] = [];
    let bytes = 0;
    for (let i = 0; i < WARMUP + SAMPLES; i++) {
      const start = performance.now();
      const change = act({ kind: 'token.move', data: { tokenId: hero, to: { x: (30 + (i % 4)) * 100, y: 2400 }, mode: 'drag' } });
      if (!change) throw new Error('movement was not committed');
      let sent = 0;
      for (const { playerId } of players) sent += planStateTransfer({ type: 'StatePatch', payload: session.patchFor(change, playerId) })?.wireBytes ?? 0;
      if (i < WARMUP) continue;
      times.push(performance.now() - start);
      bytes += sent;
    }
    const enter = performance.now();
    let whole = 0;
    for (const { playerId } of players) whole += planStateTransfer({ type: 'StateSnapshot', payload: { rev: session.rev, ...session.snapshotFor(playerId) } })?.wireBytes ?? 0;
    const entering = performance.now() - enter;
    times.sort((a, b) => a - b);
    const at = (p: number) => (times[Math.ceil(times.length * p) - 1] ?? 0).toFixed(1);
    console.info(`${count} jogadores: movimento p50 ${at(0.5)} ms, p95 ${at(0.95)} ms, ${(bytes / SAMPLES / 1024).toFixed(1)} KiB; mesa inteira para todos ${entering.toFixed(0)} ms, ${(whole / 1024).toFixed(0)} KiB`);
  }
}, 120_000);
