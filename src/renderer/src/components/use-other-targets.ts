import { useMemo } from 'react';
import { canUseSheet } from '../../../shared/sheet-access';
import type { SessionState } from '../../../shared/protocol';
import { playerColorHex, type TargetPipEntry } from '../canvas/targeting';

/** Quem mais da mesa está mirando cada token, para os dois mapas. */
export function useOtherTargets({ targets, players, tokens, characters }: SessionState, selfId: string, useTokenImage: boolean): Record<string, TargetPipEntry[]> {
  return useMemo(() => {
    const byToken: Record<string, TargetPipEntry[]> = {};
    for (const [playerId, ids] of Object.entries(targets)) {
      const player = players[playerId];
      if (playerId === selfId || !player) continue;
      const portrait = Object.values(characters).find((c) => canUseSheet(c, playerId))?.portrait ?? null;
      const image = Object.values(tokens).find((t) => t.ownerIds.includes(playerId) && t.image !== null)?.image ?? null;
      const entry: TargetPipEntry = {
        playerId, displayName: player.displayName, color: playerColorHex(playerId),
        imageSha: useTokenImage ? (image ?? portrait) : (portrait ?? image),
      };
      for (const tokenId of ids) (byToken[tokenId] ??= []).push(entry);
    }
    return byToken;
  }, [targets, players, tokens, characters, selfId, useTokenImage]);
}
