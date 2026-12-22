import { useCallback, useRef } from 'react';
import type { Token } from '../../../shared/protocol';
import { preciselySeen } from '../canvas/live-entries';

/**
 * The tokens that map effects may show. During a vision preview, only what the
 * chosen token sees. The preview is recomputed on every change and is briefly
 * absent: what it last saw still counts, or effects would vanish halfway.
 */
export function useEffectTokens(): (tokens: Readonly<Record<string, Token>>, previewId: string | null, preview: readonly Token[] | undefined) => Token[] {
  const last = useRef<{ tokenId: string; seen: ReadonlySet<string> } | null>(null);
  return useCallback((tokens, previewId, preview) => {
    const all = Object.values(tokens);
    if (previewId === null) return all;
    if (preview || last.current?.tokenId !== previewId) {
      last.current = { tokenId: previewId, seen: new Set([previewId, ...(preview ?? []).filter((token) => preciselySeen(token, false)).map((token) => token.id)]) };
    }
    const { seen } = last.current;
    return all.filter((token) => seen.has(token.id));
  }, []);
}
