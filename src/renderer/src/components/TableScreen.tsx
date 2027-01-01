import { confirmAction } from '../store/confirm';
import { tokenSide } from '../canvas/geometry';
import { allowsMapShortcut } from '../canvas/map-keyboard';
import { Icon } from './Icon';
import { VoiceMenu } from './VoiceMenu';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createDiceChatReveal } from '../dice/chat-reveal';
import { DiceChatRevealContext } from '../dice/chat-reveal-context';
import type { TableView } from '../../../shared/ipc';
import type { GameMap } from '../../../shared/protocol';
import { leaveTable, sendIntent } from '../store/table';
import { activeHomebrewRuleCount } from 'rules-engine/schemas';
import { AppOptions } from './AppOptions';
import { HomebrewRulesSettingsWindow } from './HomebrewRulesSettingsWindow';
import { CarouselSettingsWindow, VttSettingsWindow } from './TableSettingsWindows';
import { useWindowDisplay } from './useWindowDisplay';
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
import { IntegratedDice } from './IntegratedDice';
import { NativeDicePlayback } from './NativeDicePlayback';
import { createNativeDicePreferences } from '../dice/native/table-preferences';
import { Characters } from './Characters';
import { PartyGroups } from './TidyGroupSheetHost';
import { RegisteredVehicles } from './TidyVehicleSheetHost';
import { RegisteredFactions } from './TidyFactionSheetHost';
import { RollPrompt, RollRequests } from './RollRequests';
import { Chat } from './Chat';
import { CombatTracker } from './CombatTracker';
import { GmPanel } from './GmPanel';
import { CompendiumPanel } from './CompendiumPanel';
import { CompendiumDropProvider } from './CompendiumSheetDrop';
import { Map3DEditorModal } from './Map3DEditorModal';
import { type MapViewerMode, MapView } from './MapView';
import { readSectionOpen, SidebarSection, writeSectionOpen } from './SidebarSection';
import { TableTools, ToolDrawer, type TableTool } from './TableTools';
import { Tutorial } from '../tutorial/Tutorial';
import type { TutorialNeeds } from '../tutorial/topic';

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
        <p className="hint">Nenhuma rede encontrada. Confira se o computador está conectado ou se o programa de rede virtual está ligado.</p>
      ) : (
        <ul>
          {addresses.map((a) => (
            <li key={a}>
              <code>{a}:{port}</code>
              <button type="button" className="secondary" title="Copiar endereço" aria-label={`Copiar ${a}:${port}`}
                onClick={() => void copy(`${a}:${port}`)}>
                <Icon name="copy" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {feedback && <p role="status">{feedback}</p>}
      <p className="hint">Para jogar por uma rede virtual, use o endereço que o programa dela mostra.</p>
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
  const [tool, selectTool] = useState<TableTool | null>(() => readSectionOpen('tool-drawer', true) ? 'sheets' : null);
  const [settingsWindow, setSettingsWindow] = useState<'dice' | 'homebrew' | 'carousel' | 'vtt' | 'measurements' | 'voice' | null>(null);
  const display = useWindowDisplay();
  const [diceReveal] = useState(createDiceChatReveal);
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
    writeSectionOpen('tool-drawer', next !== null);
    selectTool(next);
  }
  function setChatOpen(next: boolean) {
    if (compact && next) selectTool(null);
    setShowChat(next);
  }
  // O tutorial abre os painéis de que fala e, no fim, deixa a mesa como estava (nota 0312).
  const beforeTutorial = useRef<{ tool: TableTool | null; chat: boolean } | null>(null);
  function prepareTutorial(needs: TutorialNeeds | null) {
    if (needs) {
      beforeTutorial.current ??= { tool, chat: showChat };
      if (needs.tool) setTool(needs.tool);
      if (needs.chat) setChatOpen(true);
    } else if (beforeTutorial.current) {
      setTool(beforeTutorial.current.tool);
      setShowChat(beforeTutorial.current.chat);
      beforeTutorial.current = null;
    }
  }
  const gm = view.info.role === 'gm';
  const online = Object.values(view.state.players).filter((player) => player.connected).length;
  const pending = [view.state.pendingAttacks, view.state.pendingInspirations, view.state.pendingZeroHp]
    .reduce((sum, entries) => sum + Object.keys(entries).length, 0);
  const [leaving, setLeaving] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [persistenceMessage, setPersistenceMessage] = useState<string | null>(null);
  const [stage, setStage] = useState<MapStageHandle | null>(null);
  const [selected, setSelectedIds] = useState<string[]>([]);
  const [targetingSettings, setTargetingSettings] = useState<TargetingSettings>(() => loadTargetingSettings());
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinged, setPinged] = useState<string | null>(null);
  const ping = view.state.combat?.ping;
  const hoverToken = view.state.combat?.combatants.some(c => c.tokenId === hovered) ? hovered : null;
  const lastPing = useRef(ping?.id);
  const centerToken = useCallback((id: string) => {
    const token = view.state.tokens[id];
    if (!token || token.mapId !== view.state.activeMapId) return;
    const half = tokenSide(token.size) / 2;
    stage?.centerOn?.({ x: token.position.x + half, y: token.position.y + half });
  }, [stage, view.state.tokens, view.state.activeMapId]);
  useEffect(() => {
    if (!ping || ping.id === lastPing.current) return;
    lastPing.current = ping.id;
    centerToken(ping.tokenId);
  }, [ping, centerToken]);
  const pingId = ping?.id;
  const pingToken = ping?.tokenId;
  useEffect(() => {
    if (!pingId || !pingToken) return;
    const start = window.setTimeout(() => { setPinged(pingToken); }, 0);
    const stop = window.setTimeout(() => { setPinged(null); }, 1800);
    return () => { window.clearTimeout(start); window.clearTimeout(stop); };
  }, [pingId, pingToken]);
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
  const [targetRefused, setTargetRefused] = useState<string | null>(null);
  const sendTargets = useCallback((tokenIds: string[]) => {
    void sendIntent({ kind: 'token.target', data: { tokenIds } }).then(setTargetRefused);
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
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyC' && allowsMapShortcut(e)) {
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
  const dicePreferences = useMemo(() => createNativeDicePreferences(campaignId, view.info.playerId, localStorage),
    [campaignId, view.info.playerId]);
  const dicePlayback = useSyncExternalStore(dicePreferences.subscribePlayback, dicePreferences.getPlayback);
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
    if (isHost && !(await confirmAction({ title: 'Encerrar a mesa para todos os jogadores?', action: 'Encerrar mesa', danger: true }))) return;
    setLeaving(true);
    setPersistenceMessage(null);
    try {
      const error = await leaveTable();
      if (error) setPersistenceMessage(error);
    } catch {
      setPersistenceMessage('Não foi possível encerrar a mesa. Tente novamente.');
    } finally {
      setLeaving(false);
    }
  };

  const recover = async (action: 'retry' | 'json' | 'with-packages'): Promise<void> => {
    setRecovering(true);
    setPersistenceMessage(null);
    try {
      if (action !== 'retry') {
        const result = await window.vtt.exportRecovery(action === 'with-packages' ? action : undefined);
        if (!result.ok) setPersistenceMessage(result.error.message);
        else if (result.value && action === 'with-packages') setPersistenceMessage('Cópia com pacotes ativos exportada. Restaure pelo lobby.');
        else if (result.value) setPersistenceMessage('Estado exportado. Restaure uma cópia pelo lobby. O arquivo não inclui imagens ou credenciais.');
      } else {
        const result = await window.vtt.retryPersistence();
        if (!result.ok) setPersistenceMessage(result.error.message);
      }
    } catch {
      setPersistenceMessage('Não foi possível concluir a operação de recuperação.');
    } finally {
      setRecovering(false);
    }
  };

  const persistence = isHost ? view.persistence : undefined;
  const saveLabel = persistence?.status === 'saved' ? 'Campanha salva' : persistence?.status === 'failed' ? 'Falha ao salvar' : 'Alterações não salvas';

  return (
    <DiceChatRevealContext.Provider value={diceReveal}>
    <CompendiumDropProvider key={campaignId} view={view}>
    <TableFrame drawer={tool !== null} feed={chatOpen}>
      <header className="table-header">
        <Icon name="dice-d20" className="emblem" />
        <div className="table-identity">
          <h1 title={view.state.campaign.name}>{view.state.campaign.name}</h1>
          <div><span className="role">{gm ? 'Mestre' : 'Jogador'}</span>
            {activeMap && <span className="scene-name" title={activeMap.name}>{activeMap.name}</span>}
          </div>
        </div>
        <TableTools gm={gm} online={online} tool={tool} onChange={setTool} />
        {selectedId !== null && <SelectedActor view={view} tokenId={selectedId} onOpen={openTokenSheet} />}
        <OpenWindows view={view} manager={sheetWindows} />
        <button type="button" aria-expanded={chatOpen} aria-controls="table-feed" onClick={() => { setChatOpen(!chatOpen); }}>
          <Icon name="comments" /> Chat
          {pending > 0 && <span className="tag">{pending} pendente(s)</span>}
        </button>
        <VoiceMenu view={view} onOpenSettings={() => { setSettingsWindow('voice'); }} />
        {persistence && (
          <div className={`campaign-persistence campaign-persistence--${persistence.status}`}>
            <span role="status" title={persistence.recoveryOnly ? 'Rede encerrada; salve antes de sair.' : saveLabel}>{saveLabel}</span>
            {(persistence.status === 'failed' || persistence.recoveryOnly) && (
              <div className="campaign-recovery" role="group" aria-label="Recuperação da campanha">
                <span>{persistence.recoveryOnly ? 'Rede encerrada. Recupere a campanha antes de sair.' : 'Alterações ainda em memória. Não feche o app.'}</span>
                <button type="button" disabled={leaving || recovering} onClick={() => void recover('retry')}>Tentar salvar</button>
                <button type="button" disabled={leaving || recovering} onClick={() => void recover('json')} title="Cópia JSON para restaurar no lobby, sem imagens ou credenciais">Exportar recuperação</button>
              </div>
            )}
          </div>
        )}
        {persistenceMessage && <span className="campaign-persistence-message" role="status">{persistenceMessage} <button type="button" onClick={() => { setPersistenceMessage(null); }} aria-label="Dispensar mensagem">×</button></span>}
        <Tutorial place={gm ? 'gm' : 'player'} prepare={prepareTutorial} />
        <button type="button" className="window-fullscreen" aria-keyshortcuts="F11"
          aria-label={display.state?.fullscreen ? 'Sair da tela cheia' : 'Entrar em tela cheia'} aria-pressed={display.state?.fullscreen ?? false}
          title={display.error ?? (display.state?.fullscreen ? 'Sair da tela cheia (F11)' : 'Entrar em tela cheia (F11)')}
          disabled={!display.state || display.busy} onClick={() => { void display.change({ fullscreen: !display.state?.fullscreen }); }}>
          <Icon name={display.state?.fullscreen ? 'exit-fullscreen' : 'fullscreen'} />
        </button>
        <button type="button" className="leave" onClick={() => void leave()} disabled={leaving || recovering}
          aria-label={isHost ? 'Encerrar mesa' : 'Sair da mesa'} title={isHost ? 'Encerrar mesa' : 'Sair da mesa'}>
          <Icon name="arrow-right-from-bracket" />
        </button>
      </header>
      <ToolDrawer tool={tool} onChange={setTool}>
        <div className="tool-panel" hidden={tool !== 'session'}>
          <Players view={view} />
          {gm && <RollRequests state={view.state} />}
          <HostAddresses view={view} />
          {isHost && !!view.state.compendiumPackages?.length && (
            <div>
              <button type="button" className="secondary" disabled={leaving || recovering}
                onClick={() => void recover('with-packages')}>
                {recovering ? 'Aguarde…' : 'Exportar campanha com pacotes ativos'}
              </button>
              <p className="hint">Inclui o estado da mesa, as regras e a arte dos pacotes ativos. Outras mídias e a biblioteca local ficam de fora.</p>
            </div>
          )}
        </div>
        <div className="tool-panel" hidden={tool !== 'options'}>
          <AppOptions
            onOpenSheets={sheetWindows.openWorldSettings}
            onOpenDice={() => { setSettingsWindow('dice'); }}
            onOpenHomebrew={() => { setSettingsWindow('homebrew'); }}
            activeHomebrewCount={activeHomebrewRuleCount(view.state.homebrewRules)}
            onOpenCarousel={() => { setSettingsWindow('carousel'); }}
            onOpenMeasurements={() => { setSettingsWindow('measurements'); }}
            onOpenVtt={() => { setSettingsWindow('vtt'); }}
          />
        </div>
        <div className="tool-panel" hidden={tool !== 'sheets'}>
          <Characters key={campaignId} onOpenNpc={sheetWindows.openNpc} view={view} stage={stage} onOpen={sheetWindows.openCharacter} />
          <PartyGroups key={`groups:${campaignId}`} view={view} onOpen={sheetWindows.openGroup} />
          <RegisteredVehicles key={`vehicles:${campaignId}`} view={view} onOpen={sheetWindows.openVehicle} />
          <RegisteredFactions key={`factions:${campaignId}`} view={view} onOpen={sheetWindows.openFaction} />
        </div>
        {gm && (
          <>
            <div className="tool-panel" hidden={tool !== 'encounters'}>
              {!view.state.combat && <CombatTracker view={view} onSelect={selectSingle} />}

              {activeMap && <button type="button" onClick={() => { sheetWindows.openEncounter(activeMap.id); }}>Ficha de encontro</button>}
            </div>
            <GmPanel
              tool={tool}
              view={view}
              stage={stage}
              selectedId={selectedId}
              onSelectToken={selectSingle}
              fogTool={fogTool}
              onFogTool={setFogTool}
              activeViewerMode={activeViewerMode}
              onSelectViewerMode={setMapViewerMode}
              onOpen3dEditor={open3dEditor}
            />
          </>
        )}
        {gm && <div className="tool-panel" hidden={tool !== 'catalog'}>
          <CompendiumPanel key={`compendium:${campaignId}`} view={view} active={tool === 'catalog'} />
        </div>}
      </ToolDrawer>
      {is3dEditorOpen ? (
        <div className="map" aria-hidden="true" />
      ) : !activeMap ? (
        <main className="waiting">
          <div>
            <div className="ornament" aria-hidden>✦</div>
            <h2>{gm ? 'Prepare a mesa' : 'Aguardando o mapa'}</h2>
            <p>{gm ? 'Escolha um mapa para começar ou convide o grupo para a sessão.' : 'Enquanto o mestre prepara a cena, você pode abrir sua ficha.'}</p>
            {(gm || tool !== 'sheets') && <button type="button" onClick={() => { setTool(gm ? 'maps' : 'sheets'); }}>
              <Icon name={gm ? 'map' : 'address-book'} /> {gm ? 'Abrir mapas' : 'Abrir fichas'}
            </button>}
            {gm && <button className="secondary" type="button" onClick={() => { setTool('session'); }}>Convidar jogadores</button>}
          </div>
        </main>
      ) : (
        <MapView
          view={view}
          viewerMode={activeViewerMode}
          onViewerModeChange={handleActiveViewerChange}
          highlightId={(ping && pinged) ?? hoverToken}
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
          targetRefused={targetRefused}
          onOpenSheet={openTokenSheet}
          onStage={setStage}
          {...(view.info.role === 'gm' ? { onEdit3dMap: open3dEditor } : {})}
        />
      )}
      {dicePlayback.enabled && <NativeDicePlayback key={'dice-playback:' + campaignId + ':' + view.info.playerId} view={view} reveal={diceReveal} preferences={dicePreferences} />}
      <IntegratedDice key={'dice-settings:' + campaignId + ':' + view.info.playerId} state={view.state} playerId={view.info.playerId} preferences={dicePreferences}
        role={view.info.role} open={settingsWindow === 'dice'} onClose={() => { setSettingsWindow(null); }} />
      <HomebrewRulesSettingsWindow open={settingsWindow === 'homebrew'} onClose={() => { setSettingsWindow(null); }}
        rules={view.state.homebrewRules} gm={gm} />
      <CarouselSettingsWindow open={settingsWindow === 'carousel'} onClose={() => { setSettingsWindow(null); }} />
      <VttSettingsWindow open={settingsWindow === 'vtt' || settingsWindow === 'measurements' || settingsWindow === 'voice'}
        initialSection={settingsWindow === 'measurements' || settingsWindow === 'voice' ? settingsWindow : undefined}
        onClose={() => { setSettingsWindow(null); }}
        gm={gm} targeting={targetingSettings} onTargetingChange={updateTargetingSettings} display={display} dice={dicePreferences} />
      {view.state.combat && <CombatTracker view={view} onOpen={openTokenSheet} onTarget={handleTargetToken}
        targeted={targetedIds} selected={selectedIds} onHover={setHovered} onSelect={id => {
          selectSingle(id);
          centerToken(id);
        }} />}
      <aside className="feed" id="table-feed" hidden={!chatOpen} aria-label="Atividade da mesa">
        <Chat state={view.state} chatFrom={view.chatFrom} chatEpoch={view.chatEpoch ?? 0} viewer={view.info} visible={chatOpen} diceReveal={diceReveal} />
      </aside>
      {!gm && view.state.rollRequest && <RollPrompt key={view.state.rollRequest.id} state={view.state} playerId={view.info.playerId} />}
      <TidyWindowLayer view={view} manager={sheetWindows} />
      {is3dEditorOpen && <Map3DEditorModal editingMap={editor3d.map} onClose={close3dEditor} />}
    </TableFrame>
    </CompendiumDropProvider>
    </DiceChatRevealContext.Provider>
  );
}
