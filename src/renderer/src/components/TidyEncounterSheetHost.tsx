import { useEffect, useMemo, useState } from 'react';
import { TidyEncounterSheet } from 'tidy5e-sheet';
import type { MonsterBlockView, TableView } from '../../../shared/ipc';
import { CombatTracker } from './CombatTracker';
import { buildEncounterData, encounterTokenIds } from './tidy-encounter';

export function TidyEncounterSheetHost({ view, mapId, onOpenMember, onClose }: {
  view: TableView; mapId: string; onOpenMember: (tokenId: string) => void; onClose: () => void;
}) {
  const ids = encounterTokenIds(view, mapId);
  const monsterKey = JSON.stringify([...new Set(ids.flatMap((id) => {
    const token = view.state.tokens[id];
    const monster = token?.form?.monsterId ?? token?.monsterId;
    return monster == null ? [] : [monster];
  }))].sort());
  const monsterIds = useMemo(() => JSON.parse(monsterKey) as string[], [monsterKey]);
  const [blocks, setBlocks] = useState<ReadonlyMap<string, MonsterBlockView>>(new Map());
  const [maxima, setMaxima] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void Promise.allSettled(monsterIds.map(async (id) => {
      const result = await window.vtt.monsterBlock(id);
      if (!result.ok) throw new Error(result.error.message);
      return [id, result.value] as const;
    })).then((results) => {
      if (!alive) return;
      const pairs = results.flatMap((result) => result.status === 'fulfilled' && result.value[1] !== null ? [result.value as readonly [string, MonsterBlockView]] : []);
      setBlocks(new Map(pairs));
      setError(results.some((result) => result.status === 'rejected' || result.value[1] === null)
        ? 'Alguns blocos do compêndio estão indisponíveis.' : null);
    });
    return () => { alive = false; };
  }, [monsterIds]);
  useEffect(() => {
    let alive = true;
    void window.vtt.characterHpMaxima().then((result) => {
      if (alive && result.ok) setMaxima(result.value);
    }, () => { if (alive) setMaxima({}); });
    return () => { alive = false; };
  }, [view.rev]);
  const encounter = buildEncounterData(view, mapId, blocks, maxima);
  // O próximo build Tidy insere este painel na aba Combate. A barra lateral
  // nativa permanece disponível com as mesmas ações autoritativas.
  const extension = { combatPanel: <CombatTracker view={view} onSelect={onOpenMember} /> };
  return <TidyEncounterSheet {...{ floating: true }} encounter={{ ...encounter, description: [encounter.description, error].filter(Boolean).join('\n\n') }}
    isGm={view.info.role === 'gm'} onOpenMember={onOpenMember} onClose={onClose} {...extension} />;
}
