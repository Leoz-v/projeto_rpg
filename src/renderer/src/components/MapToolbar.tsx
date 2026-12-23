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
  showRuler?: boolean;
  lightIcons?: { visible: boolean; toggle: () => void } | undefined;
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
  ['perspective', 'Perspectiva', 'cubes'],
  ['orthographic', 'Ortogonal', 'camera-orthographic'],
  ['top_down', 'Topo', 'camera-top'],
] as const;

export function MapToolbar({ tools, isGm, showRuler = true, targetCount, onClearTargets, onViewerModeChange, onEdit, onEscape, camera, lightIcons }: Props) {
  const { active, toggle, button } = tools;
  const mode = camera ? '3d' : '2d';

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!allowsMapShortcut(event)) return;
      if (showRuler && event.code === 'KeyR' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (!event.repeat) toggle('ruler');
      } else if (event.key === 'Escape') {
        onEscape?.();
        if (active === 'ruler' || active === 'route' || active === 'pins') toggle(active);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', onKeyDown); };
  }, [active, toggle, onEscape, showRuler]);

  return (
    <Toolbar orientation="vertical" className="map3d-hud" aria-label={camera ? 'Controles da câmera 3D' : 'Ferramentas do mapa'}>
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
          {cameras.map(([key, label, icon]) => (
            <button key={key} type="button" aria-pressed={camera.mode === key} className={camera.mode === key ? 'active' : ''}
              aria-label={label} title={label} onClick={() => { camera.select(key); }}>
              <Icon name={icon} />
            </button>
          ))}
        </div>
      )}
      <button type="button" {...button('targets')} aria-label={targetCount > 0 ? `Alvos (${targetCount})` : 'Alvos'} title="Opções de mira de tokens (Alt+Clique para mirar, Alt+C para limpar)">
        <Icon name="crosshairs" />
        {targetCount > 0 && <span className="map-target-count" aria-hidden="true">{targetCount}</span>}
      </button>
      {targetCount > 0 && (
        <button type="button" title="Limpar todos os alvos (Alt+C)" aria-label="Limpar alvos" aria-keyshortcuts="Alt+C" onClick={onClearTargets}>
          <Icon name="target-clear" />
        </button>
      )}
      {showRuler && (
        <button type="button" {...button('ruler')} aria-label="Régua" aria-keyshortcuts="R" title="Medir distância ou área de impacto (R)">
          <Icon name="ruler" />
        </button>
      )}
      {!camera && (
        <button type="button" {...button('route')} aria-label="Planejar rota" title="Planejar rota do token selecionado">
          <Icon name="map-pin" />
        </button>
      )}
      <button type="button" {...button('pins')} aria-label="Marcadores da cena" title="Marcadores da cena">
        <Icon name="list" />
      </button>
      <button type="button" {...button('lighting')} aria-label="Luz" title="Iluminação do mapa, tochas, lanternas e magias de luz/escuridão">
        <Icon name="lightbulb" />
      </button>
      {isGm && lightIcons && (
        <button type="button" className={lightIcons.visible ? 'active' : ''} aria-pressed={lightIcons.visible}
          aria-label="Ícones das fontes de luz" title={lightIcons.visible ? 'Ocultar ícones das fontes de luz' : 'Mostrar ícones das fontes de luz'}
          onClick={lightIcons.toggle}><Icon name={lightIcons.visible ? 'light-markers' : 'light-markers-off'} /></button>
      )}
      {isGm && !camera && (
        <button type="button" {...button('walls')} aria-label="Paredes" title="Desenhar paredes, portas, janelas e bloqueios no mapa">
          <Icon name="door-open" />
        </button>
      )}
      {isGm && (
        <button type="button" {...button('fog')} aria-label="Névoa" title="Controles de névoa de guerra manual e automática">
          <Icon name="cloud" />
        </button>
      )}
      {camera && <>
        <button type="button" className={camera.gridVisible ? 'active' : ''} aria-pressed={camera.gridVisible} aria-label="Grade" title="Grade" onClick={camera.toggleGrid}>
          <Icon name="grid" />
        </button>
        <button type="button" aria-label="Centralizar" title="Centralizar" onClick={camera.reset}><Icon name="fit" /></button>
      </>}
      {isGm && onEdit && (
        <button type="button" className="map3d-edit-btn" aria-haspopup="dialog" aria-label="Editar mapa 3D" title="Editar mapa 3D" onClick={onEdit}><Icon name="map-edit" /></button>
      )}
    </Toolbar>
  );
}
