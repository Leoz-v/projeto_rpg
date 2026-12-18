import { z } from 'zod';
import { SessionStateSchema, type SessionState } from '../shared/protocol';
import { TableError } from './table';

const RecoverySchema = z.strictObject({
  format: z.literal('vtt-campaign-recovery'),
  version: z.literal(1),
  exportedAt: z.iso.datetime(),
  rev: z.int().nonnegative(),
  state: SessionStateSchema,
});

export function readRecovery(text: string) {
  let data: unknown;
  try { data = JSON.parse(text); }
  catch { throw new TableError('JSON de recuperação inválido.'); }
  const result = RecoverySchema.safeParse(data);
  if (!result.success) throw new TableError('Arquivo de recuperação inválido ou incompatível. Selecione uma exportação v1.');
  const { state } = result.data;
  const inconsistent = (records: Record<string, { id: string }>) =>
    Object.entries(records).some(([id, record]) => record.id !== id);
  if (inconsistent(state.maps) || inconsistent(state.tokens) || inconsistent(state.characters) || inconsistent(state.content ?? {}) ||
      (state.activeMapId && !state.maps[state.activeMapId]) ||
      Object.values(state.characters).some(c => !state.players[c.ownerId]) ||
      Object.values(state.tokens).some(t => !state.maps[t.mapId] || (t.characterId && !state.characters[t.characterId])) ||
      (state.combat && (!state.combat.combatants[state.combat.turn] || state.combat.combatants.some(c => !c.event && !state.tokens[c.tokenId])))) {
    throw new TableError('A recuperação contém referências inválidas na mesa.');
  }
  return result.data;
}

export function recoveryDetails(state: SessionState, hasAsset: (hash: string) => boolean): string {
  const maps = Object.values(state.maps);
  const characters = Object.values(state.characters);
  const hashes = new Set([
    ...maps.flatMap(m => [m.background, m.scene3d]),
    ...Object.values(state.tokens).map(t => t.image),
    ...characters.map(c => c.portrait),
    ...(state.combat?.combatants ?? []).map(c => c.event?.image),
  ]);
  const missing = [...hashes].filter((hash): hash is string => !!hash && !hasAsset(hash));
  const players = Object.values(state.players).filter(p => p.role === 'player').map(p => p.displayName);
  return [
    String(maps.length) + ' mapa(s), ' + String(characters.length) + ' personagem(ns), ' + String(Object.keys(state.content ?? {}).length) + ' entrada(s) de homebrew.',
    state.combat ? 'Combate na rodada ' + String(state.combat.round) + '.' : 'Sem combate em andamento.',
    'Imagens ou cenas ausentes no cache local (' + String(missing.length) + ')' +
      (missing.length ? ' — ' + missing.slice(0, 5).map(hash => hash.slice(0, 12)).join(', ') : ''),
    'Jogadores que precisam de nova autorização (' + String(players.length) + ') — ' + players.join(', '),
    'A original será preservada. Conexões e ações pendentes não serão retomadas.',
  ].join('\n');
}
