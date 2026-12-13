import { useEffect } from 'react';
import { Toolbar } from 'react-aria-components';
import { allowsMapShortcut } from '../canvas/map-keyboard';
import type { CameraViewMode } from '../canvas3d/render/sceneManager';
import { Icon } from './Icon';
import type { MapViewerMode } from './MapView';
import type { useMapToolPanel } from './useMapToolPanel';

interface Props {
  tools: ReturnType<typeof useMapToolPanel>;
  isGm: boolean;
  targetCount: number;
  onClearTargets: () => void;
  onViewerModeChange: (mode: MapViewerMode) => void;
  onEdit?: () => void;
  onEscape?: () => void;
  camera?: {
    mode: CameraViewMode;
    select: (mode: CameraViewMode) => void;
    gridVisible: boolean;
    toggleGrid: () => void;
    reset: () => void;
  };
}

const cameras = [
  ['perspective', '3D'],
  ['orthographic', 'Ortogonal'],
  ['top_down', 'Topo'],
] as const;

export function MapToolbar({ tools, isGm, targetCount, onClearTargets, onViewerModeChange, onEdit, onEscape, camera }: Props) {
  const { active, toggle, button } = tools;
  const mode = camera ? '3d' : '2d';

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!allowsMapShortcut(event)) return;
      if (event.code === 'KeyR' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (!event.repeat) toggle('ruler');
      } else if (event.key === 'Escape') {
        onEscape?.();
        if (active === 'ruler') toggle('ruler');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', onKeyDown); };
  }, [active, toggle, onEscape]);

  return (
    <Toolbar className="map3d-hud" aria-label={camera ? 'Controles da câmera 3D' : 'Ferramentas do mapa'}>
      <div className="map3d-hud-group" role="group" aria-label="Visualizador">
        {(['2d', '3d'] as const).map(view => (
          <button key={view} type="button" aria-pressed={view === mode} className={view === mode ? 'active' : ''}
            onClick={() => { if (view !== mode) onViewerModeChange(view); }}>
            {view.toUpperCase()}
          </button>
        ))}
      </div>
      {camera && (
        <div className="map3d-hud-group" role="group" aria-label="Câmera">
          {cameras.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={camera.mode === key} className={camera.mode === key ? 'active' : ''}
              onClick={() => { camera.select(key); }}>
              {label}
            </button>
          ))}
        </div>
      )}
      <button type="button" {...button('targets')} title="Opções de mira de tokens (Alt+Clique para mirar, Alt+C para limpar)">
        <Icon name="crosshairs" /> {targetCount > 0 ? `Alvos (${targetCount})` : 'Alvos'}
      </button>
      {targetCount > 0 && (
        <button type="button" title="Limpar todos os alvos (Alt+C)" aria-keyshortcuts="Alt+C" onClick={onClearTargets}>
          Limpar alvos
        </button>
      )}
      <button type="button" {...button('ruler')} aria-keyshortcuts="R" title="Medir distância ou área de impacto (R)">
        <Icon name="ruler" /> Régua
      </button>
      <button type="button" {...button('lighting')} title="Iluminação do mapa, tochas, lanternas e magias de luz/escuridão">
        <Icon name="lightbulb" /> Luz
      </button>
      {isGm && !camera && (
        <button type="button" {...button('walls')} title="Desenhar paredes, portas, janelas e bloqueios no mapa">
          <Icon name="door-open" /> Paredes
        </button>
      )}
      {isGm && (
        <button type="button" {...button('fog')} title="Controles de névoa de guerra manual e automática">
          <Icon name="cloud" /> Névoa
        </button>
      )}
      {camera && <>
        <button type="button" className={camera.gridVisible ? 'active' : ''} aria-pressed={camera.gridVisible} onClick={camera.toggleGrid}>
          Grade
        </button>
        <button type="button" onClick={camera.reset}>Centralizar</button>
      </>}
      {isGm && onEdit && (
        <button type="button" className="map3d-edit-btn" aria-haspopup="dialog" onClick={onEdit}>Editar mapa 3D</button>
      )}
    </Toolbar>
  );
}
