import { useEffect, useState } from 'react';
import type { TokenVisionPreview } from '../../../shared/ipc';
import type { GameMap, SessionState } from '../../../shared/protocol';

/** Nunca reutiliza a projeção de outro token/mapa ou snapshot. */
export function useTokenVisionPreview(state: SessionState, map: GameMap | null, tokenId: string | null) {
  const { tokens, characters, players, publishedItemDefinitions: definitions } = state;
  const activeId = tokenId && map && tokens[tokenId]?.mapId === map.id ? tokenId : null;
  const [result, setResult] = useState<{
    tokenId: string;
    map: GameMap | null;
    tokens: typeof tokens;
    characters: typeof characters;
    players: typeof players;
    definitions: typeof definitions;
    preview: TokenVisionPreview | null;
  } | null>(null);
  useEffect(() => {
    if (activeId === null) return;
    let current = true;
    void window.vtt.tokenVisionPreview(activeId).then((r) => {
      if (current) setResult({ tokenId: activeId, map, tokens, characters, players, definitions, preview: r.ok ? r.value : null });
    }).catch(() => {
      if (current) setResult({ tokenId: activeId, map, tokens, characters, players, definitions, preview: null });
    });
    return () => { current = false; };
  }, [activeId, map, tokens, characters, players, definitions]);
  const preview = activeId !== null && result?.tokenId === activeId && result.map === map &&
    result.tokens === tokens && result.characters === characters && result.players === players &&
    result.definitions === definitions ? result.preview : null;
  return { activeId, preview };
}
