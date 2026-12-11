import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TableView } from '../../../shared/ipc';
import type { GameMap } from '../../../shared/protocol';
import { leaveTable, sendIntent } from '../store/table';
import { AboutButton } from './About';
import type { MapStageHandle } from '../canvas/MapStage';
import type { FogTool } from '../canvas/fog-render';
import {
  computeNextTargets,
  computeTemplateTargets,
  loadTargetingSettings,
  saveTargetingSettings,
  type TargetingSettings,
} from '../canvas/targeting';
import { TidyWindowLayer, useTidyWindowManager } from './TidyWindowManager';
import { canInspectToken } from './tidy-actor-access';
import { Characters } from './Characters';
import { PartyGroups } from './TidyGroupSheetHost';
import { RegisteredVehicles } from './TidyVehicleSheetHost';
import { RegisteredFactions } from './TidyFactionSheetHost';
import { Chat } from './Chat';
import { CombatTracker } from './CombatTracker';
import { GmPanel } from './GmPanel';
import { HomebrewItemCatalog } from './HomebrewItemCatalog';
import { Map3DEditorModal } from './Map3DEditorModal';
import { type MapViewerMode, MapView } from './MapView';
import { SidebarSection } from './SidebarSection';

/** A mesa: cabeçalho, barra lateral (jogadores e, para o mestre, mapas e tokens), mapa e chat. */

function Players({ view }: { view: TableView }) {
  const players = Object.entries(view.state.players).sort(([, a], [, b]) => (a.role === b.role ? a.displayName.localeCompare(b.displayName, 'pt-BR') : a.role === 'gm' ? -1 : 1));
  const onlineCount = players.filter(([, p]) => p.connected).length;
  return (
    <SidebarSection
      id="players"
      title="Na mesa"
      ariaLabel="Jogadores"
      className="players"
      badge={<span className="tag">{onlineCount}/{players.length}</span>}
      defaultOpen
    >
      <ul>
        {players.map(([id, p]) => (
          <li key={id} className={p.connected ? 'online' : 'offline'}>
            <span className="dot" aria-hidden />
            {p.displayName}
            {p.role === 'gm' && <span className="tag">mestre</span>}
            {id === view.info.playerId && <span className="tag">você</span>}
            {!p.connected && <span className="sr-only"> (desconectado)</span>}
          </li>
        ))}
      </ul>
    </SidebarSection>
  );
}

function HostAddresses({ view }: { view: TableView }) {
  const { addresses = [], port } = view.info;
  if (view.info.mode !== 'host' || port === undefined) return null;
  return (
    <SidebarSection
      id="addresses"
      title="Endereço para os jogadores"
      ariaLabel="Endereços da mesa"
      className="addresses"
      badge={<span className="tag">:{port}</span>}
      defaultOpen={false}
    >
      {addresses.length === 0 ? (
        <p className="hint">Nenhuma rede encontrada. Confira se o Tailscale ou o ZeroTier está ligado.</p>
      ) : (
        <ul>
          {addresses.map((a) => (
            <li key={a}>
              <code>
                {a}:{port}
              </code>
            </li>
          ))}
        </ul>
      )}
      <p className="hint">Na rede virtual, use o endereço dela (Tailscale começa com 100.).</p>
    </SidebarSection>
  );
}

/** Atalho para a ficha do token selecionado, respeitando a visão do jogador. */
function SelectedActor({ view, tokenId, onOpen }: { view: TableView; tokenId: string; onOpen: (id: string) => void }) {
  const token = view.state.tokens[tokenId];
  if (!token || !canInspectToken(view, token)) return null;
  return (
    <p className="selected">
      <span>Token de <strong>{token.name}</strong></span>
      <button type="button" className="link" onClick={() => { onOpen(token.id); }}>
        Abrir ficha
      </button>
    </p>
  );
}

export function TableScreen({ view }: { view: TableView }) {
  const [leaving, setLeaving] = useState(false);
  const [stage, setStage] = useState<MapStageHandle | null>(null);
  const [selected, setSelectedIds] = useState<string[]>([]);
  const [targetingSettings, setTargetingSettings] = useState<TargetingSettings>(() => loadTargetingSettings());
  const [fogTool, setFogTool] = useState<FogTool>('none');
  // Tokens removidos deixam de estar selecionados ou marcados como alvo.
  const selectedIds = selected.filter((id) => id in view.state.tokens);
  const targetedIds = useMemo(
    () => (view.state.targets[view.info.playerId] ?? []).filter((id) => id in view.state.tokens),
    [view.state.targets, view.info.playerId, view.state.tokens],
  );
  const selectedId = selectedIds[selectedIds.length - 1] ?? null;
  const selectSingle = useCallback((tokenId: string | null) => {
    setSelectedIds(tokenId === null ? [] : [tokenId]);
  }, []);
  const updateTargetingSettings = useCallback((next: TargetingSettings) => {
    setTargetingSettings(next);
    saveTargetingSettings(next);
  }, []);
  const sendTargets = useCallback((tokenIds: string[]) => {
    void sendIntent({ kind: 'token.target', data: { tokenIds } });
  }, []);
  const toggleTarget = useCallback(
    (tokenId: string) => {
      sendTargets(computeNextTargets(targetedIds, tokenId, 'sticky', false));
    },
    [targetedIds, sendTargets],
  );
  const handleTargetToken = useCallback(
    (tokenId: string, shiftKey: boolean) => {
      sendTargets(computeNextTargets(targetedIds, tokenId, targetingSettings.releaseBehavior, shiftKey));
    },
    [targetedIds, targetingSettings.releaseBehavior, sendTargets],
  );
  const handleTargetTemplate = useCallback(
    (tokenIds: string[], shiftKey: boolean) => {
      sendTargets(computeTemplateTargets(targetedIds, tokenIds, targetingSettings.releaseBehavior, shiftKey));
    },
    [targetedIds, targetingSettings.releaseBehavior, sendTargets],
  );
  const handleClearTargets = useCallback(() => {
    if (targetedIds.length > 0) sendTargets([]);
  }, [targetedIds.length, sendTargets]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyC') {
        e.preventDefault();
        handleClearTargets();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleClearTargets]);
  const isHost = view.info.mode === 'host';
  const sheetWindows = useTidyWindowManager();
  const openTokenSheet = useCallback(
    (tokenId: string) => {
      const token = view.state.tokens[tokenId];
      if (!token || !canInspectToken(view, token)) return;
      if (token.characterId !== null && view.state.characters[token.characterId]) sheetWindows.openCharacter(token.characterId);
      else sheetWindows.openNpc(token.id);
    },
    [view, sheetWindows],
  );
  const [editor3d, setEditor3d] = useState<{ map: GameMap | null } | null>(null);
  const is3dEditorOpen = view.info.role === 'gm' && editor3d !== null;
  const [viewerByMap, setViewerByMap] = useState<Record<string, MapViewerMode>>({});
  const open3dEditor = useCallback((map: GameMap | null) => {
    setEditor3d({ map });
  }, []);
  const close3dEditor = useCallback(() => {
    setEditor3d(null);
  }, []);
  const setMapViewerMode = useCallback((mapId: string, mode: MapViewerMode) => {
    setViewerByMap((prev) => ({ ...prev, [mapId]: mode }));
  }, []);

  const campaignId = view.state.campaign.id;
  const activeMap = view.state.activeMapId !== null ? (view.state.maps[view.state.activeMapId] ?? null) : null;
  const activeViewerMode: MapViewerMode = activeMap
    ? (viewerByMap[activeMap.id] ?? (activeMap.scene3d !== null ? '3d' : '2d'))
    : '2d';
  const handleActiveViewerChange = useCallback(
    (mode: MapViewerMode) => {
      if (activeMap) setMapViewerMode(activeMap.id, mode);
    },
    [activeMap, setMapViewerMode],
  );

  const leave = async (): Promise<void> => {
    if (isHost && !window.confirm('Encerrar a mesa para todos os jogadores?')) return;
    setLeaving(true);
    await leaveTable();
  };

  return (
    <div className="table">
      <header className="table-header">
        <h1>{view.state.campaign.name}</h1>
        <span className="tag">{view.info.role === 'gm' ? 'Mestre' : 'Jogador'}</span>
        <button type="button" className="secondary" onClick={sheetWindows.openWorldSettings}>
          Temas Tidy 5e
        </button>
        {view.info.role === 'gm' && activeMap && (
          <button type="button" className="secondary" onClick={() => { sheetWindows.openEncounter(activeMap.id); }}>
            Ficha de encontro
          </button>
        )}
        <AboutButton className="secondary about-button" />
        <button type="button" onClick={() => void leave()} disabled={leaving}>
          {isHost ? 'Encerrar mesa' : 'Sair da mesa'}
        </button>
      </header>
      <aside className="sidebar">
        <CombatTracker view={view} onSelect={selectSingle} />
        <Players view={view} />
        <Characters view={view} onOpen={sheetWindows.openCharacter} />
        <PartyGroups key={`groups:${campaignId}`} view={view} onOpen={sheetWindows.openGroup} />
        <RegisteredVehicles key={`vehicles:${campaignId}`} view={view} onOpen={sheetWindows.openVehicle} />
        <RegisteredFactions key={`factions:${campaignId}`} view={view} onOpen={sheetWindows.openFaction} />
        {selectedId !== null && <SelectedActor view={view} tokenId={selectedId} onOpen={openTokenSheet} />}
        {view.info.role === 'gm' && (
          <GmPanel
            view={view}
            stage={stage}
            selectedId={selectedId}
            fogTool={fogTool}
            onFogTool={setFogTool}
            activeViewerMode={activeViewerMode}
            onSelectViewerMode={setMapViewerMode}
            onOpen3dEditor={open3dEditor}
          />
        )}
        {view.info.role === 'gm' && <HomebrewItemCatalog key={`homebrew:${campaignId}`} view={view} />}
        <HostAddresses view={view} />
      </aside>
      {is3dEditorOpen ? (
        <div className="map" aria-hidden="true" />
      ) : (
        <MapView
          view={view}
          viewerMode={activeViewerMode}
          onViewerModeChange={handleActiveViewerChange}
          selectedIds={selectedIds}
          targetedIds={targetedIds}
          targetingSettings={targetingSettings}
          onTargetingSettings={updateTargetingSettings}
          fogTool={fogTool}
          onFogTool={setFogTool}
          onSelect={setSelectedIds}
          onToggleTarget={toggleTarget}
          onTargetToken={handleTargetToken}
          onTargetTemplate={handleTargetTemplate}
          onClearTargets={handleClearTargets}
          onOpenSheet={openTokenSheet}
          onStage={setStage}
          {...(view.info.role === 'gm' ? { onEdit3dMap: open3dEditor } : {})}
        />
      )}
      <Chat state={view.state} chatFrom={view.chatFrom} viewer={view.info} />
      <TidyWindowLayer view={view} manager={sheetWindows} />
      {is3dEditorOpen && <Map3DEditorModal editingMap={editor3d.map} onClose={close3dEditor} />}
    </div>
  );
}
