import { Icon } from './Icon';
import { useAnchoredPopover } from './useAnchoredPopover';
import { type PointerEvent as ReactPointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { TidyActorLimitedSheet, TidyNpcSheet, TidySettingsScope, TidyWorldSettingsDialog } from '../tidy';
import { canInspectToken, canOpenFullCharacter, canOpenFullNpc, limitedCharacter, limitedToken } from './tidy-actor-access';
import { TidyEncounterSheetHost } from './TidyEncounterSheetHost';
import { TidyGroupSheetHost } from './TidyGroupSheetHost';
import { TidyVehicleSheetHost } from './TidyVehicleSheetHost';
import { TidyFactionSheetHost } from './TidyFactionSheetHost';
import type { MonsterBlockView, TableView } from '../../../shared/ipc';
import type { SyncedSheetPreferences } from '../../../shared/protocol';
import { TidyCharacterSheetHost, TidyNpcSheetHost } from './TidySheetHost';
import { EncumbranceRuleControl } from './EncumbranceRuleControl';
import { BankedInspirationSettings } from './BankedInspirationSettings';
import { useCompendiumDropTarget, type CompendiumRecipient } from './CompendiumSheetDrop';

export type TidyWindowSpec =
  | { id: string; kind: 'character'; characterId: string }
  | { id: string; kind: 'npc'; tokenId: string }
  | { id: string; kind: 'creature-reference'; monsterId: string; name: string }
  | { id: string; kind: 'world-settings' }
  | { id: string; kind: 'encounter'; mapId: string }
  | { id: string; kind: 'group'; groupId: string }
  | { id: string; kind: 'vehicle'; vehicleId: string }
  | { id: string; kind: 'faction'; factionId: string };

interface ManagedWindow {
  spec: TidyWindowSpec;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  minimized: boolean;
}

const DEFAULT_WIDTH = 920;
const DEFAULT_HEIGHT = 760;

/**
 * Gerenciador multi-janelas flutuantes para fichas Tidy 5e no `projeto_rpg`.
 * Permite abrir múltiplas fichas (PCs, PdMs/Monstros e Configurações Tidy 5e)
 * simultaneamente sobre o mapa, com arraste, redimensionamento, minimização e foco por z-index.
 */
export function useTidyWindowManager() {
  const [windows, setWindows] = useState<ManagedWindow[]>([]);
  const nextZRef = useRef(70);
  const reserveZIndex = useCallback(() => ++nextZRef.current, []);

  const openWindow = useCallback((spec: TidyWindowSpec) => {
    const z = reserveZIndex();
    setWindows((prev) => {
      const existing = prev.find((w) => w.spec.id === spec.id);
      if (existing) {
        return prev.map((w) =>
          w.spec.id === spec.id ? { ...w, zIndex: z, minimized: false } : w,
        );
      }
      const offset = (prev.length % 6) * 28;
      const maxX = Math.max(24, window.innerWidth - DEFAULT_WIDTH - 24);
      const maxY = Math.max(48, window.innerHeight - DEFAULT_HEIGHT - 24);
      const x = Math.min(maxX, 72 + offset);
      const y = Math.min(maxY, 56 + offset);
      return [
        ...prev,
        {
          spec,
          x,
          y,
          width: Math.min(DEFAULT_WIDTH, Math.max(680, window.innerWidth - 48)),
          height: Math.min(DEFAULT_HEIGHT, Math.max(520, window.innerHeight - 80)),
          zIndex: z,
          minimized: false,
        },
      ];
    });
  }, [reserveZIndex]);

  const closeWindow = useCallback((id: string) => {
    setWindows((prev) => prev.filter((w) => w.spec.id !== id));
  }, []);

  const focusWindow = useCallback((id: string) => {
    const z = reserveZIndex();
    setWindows((prev) => prev.map((w) => (w.spec.id === id ? { ...w, zIndex: z } : w)));
  }, [reserveZIndex]);

  const moveWindow = useCallback((id: string, x: number, y: number) => {
    setWindows((prev) => prev.map((w) => (w.spec.id === id ? { ...w, x, y } : w)));
  }, []);

  const toggleMinimize = useCallback((id: string) => {
    setWindows((prev) =>
      prev.map((w) => (w.spec.id === id ? { ...w, minimized: !w.minimized } : w)),
    );
  }, []);

  const openCharacter = useCallback(
    (characterId: string) => {
      openWindow({ id: `char:${characterId}`, kind: 'character', characterId });
    },
    [openWindow],
  );

  const openNpc = useCallback(
    (tokenId: string) => {
      openWindow({ id: `npc:${tokenId}`, kind: 'npc', tokenId });
    },
    [openWindow],
  );

  const openCreatureReference = useCallback((monsterId: string, name: string) => {
    openWindow({ id: 'creature-reference:' + monsterId, kind: 'creature-reference', monsterId, name });
  }, [openWindow]);

  const openWorldSettings = useCallback(() => {
    openWindow({ id: 'tidy:world-settings', kind: 'world-settings' });
  }, [openWindow]);

  const openEncounter = useCallback((mapId: string) => {
    openWindow({ id: `encounter:${mapId}`, kind: 'encounter', mapId });
  }, [openWindow]);

  const openGroup = useCallback((groupId: string) => {
    openWindow({ id: `group:${groupId}`, kind: 'group', groupId });
  }, [openWindow]);

  const openVehicle = useCallback((vehicleId: string) => {
    openWindow({ id: `vehicle:${vehicleId}`, kind: 'vehicle', vehicleId });
  }, [openWindow]);

  const openFaction = useCallback((factionId: string) => {
    openWindow({ id: `faction:${factionId}`, kind: 'faction', factionId });
  }, [openWindow]);

  return {
    windows,
    reserveZIndex,
    openWindow,
    openFaction,
    openVehicle,
    openCharacter,
    openGroup,
    openEncounter,
    openNpc,
    openCreatureReference,
    openWorldSettings,
    closeWindow,
    focusWindow,
    moveWindow,
    toggleMinimize,
  };
}

function windowLabel(view: TableView, spec: TidyWindowSpec): string | undefined {
  const state = view.state;
  switch (spec.kind) {
    case 'character': return state.characters[spec.characterId]?.name;
    case 'npc': {
      const token = state.tokens[spec.tokenId];
      return token && canInspectToken(view, token) ? token.name : undefined;
    }
    case 'creature-reference': return view.info.role === 'gm' ? spec.name : undefined;
    case 'encounter': return view.info.role === 'gm' && spec.mapId === state.activeMapId ? 'Encontro' : undefined;
    case 'group': return state.groups?.[spec.groupId]?.name;
    case 'vehicle': return state.vehicles?.[spec.vehicleId]?.name;
    case 'faction': return state.factions?.[spec.factionId]?.name;
    case 'world-settings': return 'Temas e regras da ficha';
  }
}

export function OpenWindows({ view, manager }: { view: TableView; manager: ReturnType<typeof useTidyWindowManager> }) {
  const { setTrigger, attachPanel, style, close } = useAnchoredPopover('bottom-end');
  const visible = manager.windows.flatMap((win) => {
    const label = windowLabel(view, win.spec);
    return label ? [{ ...win, label }] : [];
  });
  if (!visible.length) return null;
  return (
    <>
      <button type="button" ref={setTrigger} popoverTarget="open-windows" aria-label="Janelas abertas" title="Janelas abertas">
        <Icon name="window-restore" /> {visible.length}
      </button>
      <div id="open-windows" popover="auto" ref={attachPanel} style={style}>
        <strong>Janelas abertas</strong>
        {visible.map(({ spec, label, minimized }) => (
          <button type="button" key={spec.id} onClick={() => {
            manager.openWindow(spec);
            close();
          }}>
            <Icon name={minimized ? 'window-restore' : 'window-maximize'} />
            {label}
            {minimized && <small>Minimizada</small>}
          </button>
        ))}
      </div>
    </>
  );
}

function FloatingFrame({
  win,
  label,
  onFocus,
  onMove,
  onToggleMinimize,
  onClose,
  children,
  recipient,
}: {
  win: ManagedWindow;
  label: string;
  onFocus: () => void;
  onMove: (x: number, y: number) => void;
  onToggleMinimize: () => void;
  onClose: () => void;
  children: ReactNode;
  recipient?: CompendiumRecipient;
}) {
  const { setNodeRef, isOver } = useCompendiumDropTarget(win.spec.id, recipient, win.minimized);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const onPointerDownBar = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if ((e.target as HTMLElement).closest('button')) return;
    onFocus();
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: win.x, origY: win.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMoveBar = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const nextX = Math.max(-win.width + 180, Math.min(window.innerWidth - 180, dragRef.current.origX + dx));
    const nextY = Math.max(0, Math.min(window.innerHeight - 40, dragRef.current.origY + dy));
    onMove(nextX, nextY);
  };

  const onPointerUpBar = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (dragRef.current) {
      dragRef.current = null;
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div
      id={'compendium-target:' + win.spec.id}
      data-compendium-frame=""
      data-compendium-recipient-kind={recipient?.kind}
      data-compendium-recipient-id={recipient?.id}
      data-compendium-minimized={win.minimized}
      ref={setNodeRef}
      data-compendium-over={isOver || undefined}
      style={{
        position: 'fixed',
        left: `${win.x}px`,
        top: `${win.y}px`,
        width: win.minimized ? '20rem' : `${win.width}px`,
        height: win.minimized ? 'auto' : `${win.height}px`,
        zIndex: win.zIndex,
        display: 'flex',
        flexDirection: 'column',
        resize: win.minimized ? 'none' : 'both',
        overflow: 'hidden',
        borderRadius: 'var(--radius)',
        boxShadow: isOver ? '0 0 0 3px #d5b76c, 0 18px 48px rgba(0, 0, 0, 0.72)' : '0 18px 48px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(159, 146, 117, 0.55)',
      }}
      onPointerDown={onFocus}
      onFocus={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onFocus();
      }}
    >
      {/* Draggable Floating Window Chrome */}
      <div
        onPointerDown={onPointerDownBar}
        onPointerMove={onPointerMoveBar}
        onPointerUp={onPointerUpBar}
        onDoubleClick={onToggleMinimize}
        className="sheet-handle"
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          <Icon name="grip-vertical" /> {label}
        </span>
        <div style={{ display: 'flex', gap: '0.25rem' }}>
          <button
            type="button"
            title={win.minimized ? 'Restaurar janela' : 'Minimizar janela'}
            aria-label={win.minimized ? 'Restaurar janela' : 'Minimizar janela'}
            onClick={onToggleMinimize}
          >
            <Icon name={win.minimized ? 'window-restore' : 'minus'} />
          </button>
          <button
            type="button"
            title="Fechar janela"
            aria-label="Fechar janela"
            onClick={onClose}
          >
            <Icon name="xmark" />
          </button>
        </div>
      </div>

      {(
        <div hidden={win.minimized} style={{ flex: '1 1 0%', minHeight: 0, display: win.minimized ? 'none' : 'flex', flexDirection: 'column' }}>
          {children}
        </div>
      )}
    </div>
  );
}

function CreatureReference({ monsterId, onClose }: { monsterId: string; onClose: () => void }) {
  const [block, setBlock] = useState<MonsterBlockView | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void window.vtt.monsterBlock(monsterId).then(result => { if (active) setBlock(result.ok ? result.value : null); },
      () => { if (active) setBlock(null); });
    return () => { active = false; };
  }, [monsterId]);
  if (block === undefined) return <p role="status">Carregando bloco...</p>;
  return <TidyNpcSheet block={block} isGm floating onClose={onClose} />;
}

export function TidyWindowLayer({
  view,
  manager,
}: {
  view: TableView;
  manager: ReturnType<typeof useTidyWindowManager>;
}) {
  return (
    <>
      {manager.windows.map((win) => {
        const scope = { campaignId: view.state.campaign.id, playerId: view.info.playerId };
        const key = JSON.stringify([scope.campaignId, scope.playerId, win.spec.id]);
        const close = () => { manager.closeWindow(win.spec.id); };
        const frame = (label: string, content: ReactNode) => (
          <FloatingFrame key={key} win={win} label={label}
            onFocus={() => { manager.focusWindow(win.spec.id); }}
            onMove={(x, y) => { manager.moveWindow(win.spec.id, x, y); }}
            onToggleMinimize={() => { manager.toggleMinimize(win.spec.id); }} onClose={close}>
            <TidySettingsScope scope={scope}>{content}</TidySettingsScope>
          </FloatingFrame>
        );
        if (win.spec.kind === 'faction') {
          const faction = view.state.factions?.[win.spec.factionId];
          if (!faction) return null;
          return frame(faction.name, <TidyFactionSheetHost faction={faction} view={view} onClose={close} onOpenMember={manager.openCharacter} onOpenFaction={manager.openFaction} />);
        }
        if (win.spec.kind === 'vehicle') {
          const vehicle = view.state.vehicles?.[win.spec.vehicleId];
          if (!vehicle) return null;
          return frame(vehicle.name, <TidyVehicleSheetHost vehicle={vehicle} view={view} onClose={close} />);
        }
        if (win.spec.kind === 'group') {
          const group = view.state.groups?.[win.spec.groupId];
          if (!group) return null;
          return frame(group.name, <TidyGroupSheetHost group={group} view={view} onClose={close} onOpenMember={manager.openCharacter} />);
        }
        if (win.spec.kind === 'creature-reference') {
          return view.info.role === 'gm' ? frame(win.spec.name, <CreatureReference monsterId={win.spec.monsterId} onClose={close} />) : null;
        }
        if (win.spec.kind === 'encounter') {
          if (view.info.role !== 'gm' || view.state.activeMapId !== win.spec.mapId) return null;
          return frame('Encontro', <TidyEncounterSheetHost view={view} mapId={win.spec.mapId} onClose={close}
                onOpenReference={manager.openCreatureReference} onOpenMember={(tokenId) => {
                  const token = view.state.tokens[tokenId];
                  if (!token) return;
                  if (token.characterId !== null && view.state.characters[token.characterId]) manager.openCharacter(token.characterId);
                  else manager.openNpc(token.id);
                }} />);
        }
        if (win.spec.kind === 'world-settings') {
          return (
            <TidyWorldSettingsDialog
              key={JSON.stringify([view.state.campaign.id, view.info.playerId, win.spec.id])}
              persistenceScope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }}
              {...{ bankedInspirationPanel: <BankedInspirationSettings config={view.state.bankedInspiration} isGm={view.info.role === 'gm'}/>, homebrewPanel: view.info.role === 'gm' ? <div className="stack"><p className="hint">A penalidade de deslocamento por carga é uma regra opcional por personagem, salva no host.</p>{Object.values(view.state.characters).map(character => <fieldset key={character.id}><legend>{character.name}</legend><EncumbranceRuleControl character={character}/></fieldset>)}</div> : undefined,
                preferenceSync: view.state.sheetPreferences === undefined ? undefined : {
                record: view.state.sheetPreferences[view.info.playerId] ?? null,
                save: async (expectedRevision: number, settings: SyncedSheetPreferences): Promise<string | null> => {
                  const result = await window.vtt.sendIntent({ kind: 'preferences.sheet.save', data: { expectedRevision, settings } });
                  return !result.ok ? result.error.message : result.value.status === 'rejected' ? result.value.message : result.value.status === 'pending_gm' ? 'Aguardando aprovação do mestre' : null;
                },
              } }}
              onClose={() => {
                manager.closeWindow(win.spec.id);
              }}
            />
          );
        }

        if (win.spec.kind === 'character') {
          const character = view.state.characters[win.spec.characterId];
          if (!character) return null;
          if (!canOpenFullCharacter(view, character)) {
            return frame(character.name, <TidyActorLimitedSheet {...{ floating: true }} actor={limitedCharacter(character)} onClose={close} />);
          }
          return (
            <FloatingFrame
              key={key}
              win={win}
              label={character.name}
              recipient={{ kind: 'character', id: character.id }}
              onFocus={() => {
                manager.focusWindow(win.spec.id);
              }}
              onMove={(x, y) => {
                manager.moveWindow(win.spec.id, x, y);
              }}
              onToggleMinimize={() => {
                manager.toggleMinimize(win.spec.id);
              }}
              onClose={() => {
                manager.closeWindow(win.spec.id);
              }}
            >
              <TidyCharacterSheetHost
                view={view}
                characterId={win.spec.characterId}
                floating
                onClose={() => {
                  manager.closeWindow(win.spec.id);
                }}
              />
            </FloatingFrame>
          );
        }

        const token = view.state.tokens[win.spec.tokenId];
        if (!token || !canInspectToken(view, token)) return null;
        if (!canOpenFullNpc(view, token)) {
          return frame(token.name, <TidyActorLimitedSheet {...{ floating: true }} actor={limitedToken(token)} onClose={close} />);
        }
        return (
          <FloatingFrame
            key={key}
            win={win}
            label={token.name}
            recipient={{ kind: 'npc', id: token.id }}
            onFocus={() => {
              manager.focusWindow(win.spec.id);
            }}
            onMove={(x, y) => {
              manager.moveWindow(win.spec.id, x, y);
            }}
            onToggleMinimize={() => {
              manager.toggleMinimize(win.spec.id);
            }}
            onClose={() => {
              manager.closeWindow(win.spec.id);
            }}
          >
            <TidyNpcSheetHost
              token={token}
              view={view}
              floating
              onClose={() => {
                manager.closeWindow(win.spec.id);
              }}
            />
          </FloatingFrame>
        );
      })}
    </>
  );
}
