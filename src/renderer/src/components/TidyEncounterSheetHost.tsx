import { useEffect, useMemo, useState } from 'react';
import { TidyEncounterSheet } from 'tidy5e-sheet';
import type { MonsterBlockView, TableView } from '../../../shared/ipc';
import { CombatTracker } from './CombatTracker';
import { buildEncounterData, encounterTokenIds } from './tidy-encounter';
import { EncounterManagement, EncounterLoot, useEncounterAction } from './EncounterManagement';
import { useInventoryLabels } from './inventory-labels';

export function TidyEncounterSheetHost({ view, mapId, onOpenMember, onClose }: {
  view: TableView; mapId: string; onOpenMember: (tokenId: string) => void; onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState('');
  const selected = view.state.encounters?.[selectedId];
  const saved = selected?.mapId === mapId ? selected : undefined;
  const action = useEncounterAction();
  const label = useInventoryLabels(saved?.inventory.items ?? []);
  const ids = view.state.combat || !saved ? encounterTokenIds(view, mapId) : saved.tokenIds;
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
  const live = buildEncounterData(view, mapId, blocks, maxima, saved?.tokenIds);
  const encounter = saved ? { ...live, id: saved.id, name: saved.name, description: [saved.description, view.state.combat ? 'Durante o combate, a ordem exibida é a ordem atual do mapa.' : 'Lista de tokens salvos neste encontro.'].join('\n\n'), inventory: saved.inventory.items.map((i) => ({ id: i.instanceId, name: label(i), quantity: i.quantity })), currency: saved.inventory.currency, supportsTreasure: true } : live;
  // O próximo build Tidy insere este painel na aba Combate. A barra lateral
  // nativa permanece disponível com as mesmas ações autoritativas.
  const extension = { combatPanel: <CombatTracker view={view} onSelect={onOpenMember} />,
    managementPanel: <EncounterManagement view={view} mapId={mapId} selected={saved} select={setSelectedId} action={action} />,
    lootPanel: saved ? <EncounterLoot key={saved.id} encounter={saved} view={view} action={action} /> : undefined,
  };
  return <TidyEncounterSheet {...{ floating: true }} encounter={{ ...encounter, description: [encounter.description, error].filter(Boolean).join('\n\n') }}
    isGm={view.info.role === 'gm'} onOpenMember={onOpenMember} onClose={onClose} {...extension} />;
}
