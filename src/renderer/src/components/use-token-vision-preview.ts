import { useEffect, useMemo, useState } from 'react';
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
  // A memória é independente da lista de tokens detectados. Não espere a
  // resposta IPC para escolher a perspectiva quando o token se move.
  const observer = activeId === null ? undefined : tokens[activeId];
  const characterOwner = observer?.characterId ? characters[observer.characterId]?.ownerId : undefined;
  const playerId = preview?.playerId ?? [characterOwner, ...(observer?.ownerIds ?? [])]
    .find((id) => id !== undefined && players[id]?.role === 'player') ?? null;
  // A geometria/iluminação redigida vem da projeção, mas a memória do
  // snapshot atual do GM já é autoritativa. Nunca substituí-la por uma
  // resposta IPC anterior ou por uma memória de outro jogador.
  const renderedMap = useMemo(() => {
    if (!map || !preview) return map;
    const bits = playerId === null ? undefined : map.fog.explored[playerId];
    return {
      ...preview.map,
      fog: { ...preview.map.fog, explored: playerId === null
        ? preview.map.fog.explored
        : bits === undefined ? {} : { [playerId]: bits } },
    };
  }, [map, preview, playerId]);
  return { activeId, preview, playerId, renderedMap };
}
