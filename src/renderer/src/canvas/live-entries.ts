import type { TableView } from '../../../shared/ipc';
import type { ChatEntry, SessionState, Token } from '../../../shared/protocol';

/** The parts of a table view that map effects read. Always the viewer's own, already redacted by the Host. */
export interface LiveSnapshot<T extends EffectToken = EffectToken> {
  rev: number;
  chatFrom: number;
  info: Pick<TableView['info'], 'role' | 'playerId'>;
  state: Pick<SessionState, 'activeMapId' | 'campaign'> & { tokens: Readonly<Record<string, T>>; chat: readonly ChatEntry[] };
}

export type EffectToken = Pick<Token, 'id' | 'mapId' | 'hidden' | 'detectionLevel'>;

/** The viewer knows exactly where the token is. */
export function preciselySeen<T extends EffectToken>(token: T | undefined, gm: boolean): token is T {
  return token !== undefined && (gm || (!token.hidden && token.detectionLevel !== 'imprecise'));
}

/**
 * Entries appended by a single live revision on the same map. History, map
 * switches, reconnects and gaps yield nothing, so no effect is ever replayed.
 */
export function liveEntries(before: LiveSnapshot, after: LiveSnapshot): ChatEntry[] {
  const a = before.state;
  const b = after.state;
  if (after.rev !== before.rev + 1 || a.campaign.id !== b.campaign.id
    || before.info.playerId !== after.info.playerId || before.info.role !== after.info.role
    || !b.activeMapId || a.activeMapId !== b.activeMapId) return [];
  const end = before.chatFrom + a.chat.length;
  if (after.chatFrom > end || after.chatFrom + b.chat.length <= end) return [];
  const known = new Set(a.chat.map((entry) => entry.id));
  return b.chat.slice(Math.max(0, end - after.chatFrom)).filter((entry) => !known.has(entry.id));
}
