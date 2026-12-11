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
import { OpenWindows, TidyWindowLayer, useTidyWindowManager } from './TidyWindowManager';
import { canInspectToken } from './tidy-actor-access';
import { TableFrame } from './TableFrame';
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

const tools = {
  sheets: ['Fichas', 'address-book'],
  maps: ['Mapas', 'map'],
  tokens: ['Tokens', 'chess-pawn'],
  encounters: ['Encontros', 'shield-halved'],
  journey: ['Jornada', 'compass'],
  catalog: ['Homebrew', 'book-open'],
  session: ['Sessão', 'users'],
} as const;

export type TableTool = keyof typeof tools;
const gmTools: TableTool[] = ['maps', 'tokens', 'encounters', 'journey', 'catalog'];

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
  const [feedback, setFeedback] = useState('');
  const copy = async (address: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(address);
      setFeedback(`Endereço copiado: ${address}`);
    } catch {
      setFeedback('Selecione o endereço acima e copie pelo teclado.');
    }
  };
  if (view.info.mode !== 'host' || port === undefined) return null;
  return (
    <SidebarSection
      id="addresses"
      title="Endereço para os jogadores"
      ariaLabel="Endereços da mesa"
      className="addresses"
      badge={<span className="tag">:{port}</span>}
      defaultOpen
    >
      {addresses.length === 0 ? (
        <p className="hint">Nenhuma rede encontrada. Confira se o Tailscale ou o ZeroTier está ligado.</p>
      ) : (
        <ul>
          {addresses.map((a) => (
            <li key={a}>
              <code>{a}:{port}</code>
              <button type="button" className="secondary" title="Copiar endereço" aria-label={`Copiar ${a}:${port}`}
                onClick={() => void copy(`${a}:${port}`)}>
                <i className="fa-solid fa-copy" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {feedback && <p role="status">{feedback}</p>}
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
  const [tool, selectTool] = useState<TableTool | null>('sheets');
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 1080px)').matches);
  const [showChat, setShowChat] = useState(() => !compact);
  const chatOpen = showChat && (!compact || !tool);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 1080px)');
    const resize = (): void => { setCompact(query.matches); };
    query.addEventListener('change', resize);
    return () => { query.removeEventListener('change', resize); };
  }, []);
  function setTool(next: TableTool | null) {
    if (compact && next) setShowChat(false);
    selectTool(next);
  }
  function setChatOpen(next: boolean) {
    if (compact && next) selectTool(null);
    setShowChat(next);
  }
  const gm = view.info.role === 'gm';
  const rail: TableTool[] = ['sheets', ...(gm ? gmTools : []), 'session'];
  const online = Object.values(view.state.players).filter((player) => player.connected).length;
  const pending = [view.state.pendingAttacks, view.state.pendingInspirations, view.state.pendingZeroHp]
    .reduce((sum, entries) => sum + Object.keys(entries).length, 0);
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

  const navigation = (
    <nav className={gm ? 'rail' : 'player-tools'} aria-label="Ferramentas da mesa">
      {rail.map((key) => (
        <button key={key} type="button" aria-label={tools[key][0]} aria-pressed={tool === key} aria-controls="table-panel"
          aria-describedby={!gm && key === 'session' ? 'player-count' : undefined}
          onClick={() => { setTool(tool === key ? null : key); }}>
          <i className={`fa-solid fa-${tools[key][1]}`} aria-hidden />
          {tools[key][0]}
          {!gm && key === 'session' && <span id="player-count" className="online-count">{online} online</span>}
        </button>
      ))}
    </nav>
  );

  return (
    <TableFrame withRail={gm} drawer={tool !== null} feed={chatOpen}>
      <header className="table-header">
        <i className="fa-solid fa-dice-d20 emblem" aria-hidden />
        <h1 title={view.state.campaign.name}>{view.state.campaign.name}</h1>
        <span className="role">{gm ? 'Mestre' : 'Jogador'}</span>
        {activeMap && <span className="scene-name" title={activeMap.name}><i className="fa-solid fa-map" aria-hidden /> {activeMap.name}</span>}
        {selectedId !== null && <SelectedActor view={view} tokenId={selectedId} onOpen={openTokenSheet} />}
        {gm ? <button type="button" className="participants" aria-label={`Sessão, ${online} online`} aria-pressed={tool === 'session'} onClick={() => { setTool(tool === 'session' ? null : 'session'); }}>
          <i className="fa-solid fa-users" aria-hidden /> {online} <span>online</span>
        </button> : navigation}
        <OpenWindows view={view} manager={sheetWindows} />
        <button type="button" aria-expanded={chatOpen} aria-controls="table-feed" onClick={() => { setChatOpen(!chatOpen); }}>
          <i className="fa-solid fa-comments" aria-hidden /> Chat{view.state.combat && !chatOpen && ' · Combate'}
          {pending > 0 && <span className="tag">{pending} pendente(s)</span>}
        </button>
        <button type="button" className="leave" onClick={() => void leave()} disabled={leaving}
          aria-label={isHost ? 'Encerrar mesa' : 'Sair da mesa'} title={isHost ? 'Encerrar mesa' : 'Sair da mesa'}>
          <i className="fa-solid fa-arrow-right-from-bracket" aria-hidden />
        </button>
      </header>
      {gm && navigation}
      <aside className="tool-drawer" id="table-panel" aria-label={tool ? tools[tool][0] : undefined} hidden={!tool}>
        <div className="panel-title">
          {tool && <><i className={`fa-solid fa-${tools[tool][1]}`} aria-hidden /> {tools[tool][0]}</>}
          <button type="button" aria-label="Recolher painel" onClick={() => { setTool(null); }}>
            <i className="fa-solid fa-angles-left" aria-hidden />
          </button>
        </div>
        <div className="tool-panel" hidden={tool !== 'session'}>
          <Players view={view} />
          <HostAddresses view={view} />
          <button type="button" className="secondary" onClick={sheetWindows.openWorldSettings}>
            <i className="fa-solid fa-gear" aria-hidden /> Temas e regras da ficha
          </button>
          <AboutButton className="secondary" />
        </div>
        <div className="tool-panel" hidden={tool !== 'sheets'}>
          <Characters view={view} stage={stage} onOpen={sheetWindows.openCharacter} />
          <PartyGroups key={`groups:${campaignId}`} view={view} onOpen={sheetWindows.openGroup} />
          <RegisteredVehicles key={`vehicles:${campaignId}`} view={view} onOpen={sheetWindows.openVehicle} />
          <RegisteredFactions key={`factions:${campaignId}`} view={view} onOpen={sheetWindows.openFaction} />
        </div>
        {gm && (
          <>
            <div className="tool-panel" hidden={tool !== 'encounters'}>
              {!view.state.combat && <CombatTracker view={view} onSelect={selectSingle} />}
              {view.state.combat && !chatOpen && (
                <button type="button" className="secondary" onClick={() => { setChatOpen(true); }}>Ver combate no chat</button>
              )}
              {activeMap && <button type="button" onClick={() => { sheetWindows.openEncounter(activeMap.id); }}>Ficha de encontro</button>}
            </div>
            <GmPanel
              tool={tool}
              view={view}
              stage={stage}
              selectedId={selectedId}
              fogTool={fogTool}
              onFogTool={setFogTool}
              activeViewerMode={activeViewerMode}
              onSelectViewerMode={setMapViewerMode}
              onOpen3dEditor={open3dEditor}
            />
            <div className="tool-panel" hidden={tool !== 'catalog'}>
              <HomebrewItemCatalog key={`homebrew:${campaignId}`} view={view} />
            </div>
          </>
        )}
      </aside>
      {is3dEditorOpen ? (
        <div className="map" aria-hidden="true" />
      ) : !activeMap ? (
        <main className="waiting">
          <div>
            <div className="ornament" aria-hidden>✦</div>
            <h2>{gm ? 'Prepare a mesa' : 'Aguardando o mapa'}</h2>
            <p>{gm ? 'Escolha um mapa para começar ou convide o grupo para a sessão.' : 'Enquanto o mestre prepara a cena, você pode abrir sua ficha.'}</p>
            {(gm || tool !== 'sheets') && <button type="button" onClick={() => { setTool(gm ? 'maps' : 'sheets'); }}>
              <i className={gm ? 'fa-solid fa-map' : 'fa-solid fa-address-book'} aria-hidden /> {gm ? 'Abrir mapas' : 'Abrir fichas'}
            </button>}
            {gm && <button className="secondary" type="button" onClick={() => { setTool('session'); }}>Convidar jogadores</button>}
          </div>
        </main>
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
      <aside className="feed" id="table-feed" hidden={!chatOpen} aria-label="Atividade da mesa">
        {view.state.combat && <CombatTracker view={view} onSelect={selectSingle} />}
        <Chat state={view.state} chatFrom={view.chatFrom} viewer={view.info} visible={chatOpen} />
      </aside>
      <TidyWindowLayer view={view} manager={sheetWindows} />
      {is3dEditorOpen && <Map3DEditorModal editingMap={editor3d.map} onClose={close3dEditor} />}
    </TableFrame>
  );
}
