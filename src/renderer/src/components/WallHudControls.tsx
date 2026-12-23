import { type GameMap, type WallKind, wallIsDoor } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import type { WallTool } from './lighting-hud-helpers';

/**
 * Barra flutuante para desenhar e editar paredes, portas, janelas e barreiras no mapa 2D (exclusiva do mestre).
 */

interface Props {
  map: GameMap;
  wallTool: WallTool;
  wallHeightFeet: number | undefined;
  convertWallKind: WallKind;
  onWallHeightFeet: (height: number | undefined) => void;
  onConvertWallKind: (kind: WallKind) => void;
  onWallTool: (tool: WallTool) => void;
  onError: (message: string | null) => void;
}

const WALL_KIND_OPTIONS: readonly { kind: WallKind; label: string }[] = [
  { kind: 'wall', label: 'Parede sólida' },
  { kind: 'terrain_wall', label: 'Parede de terreno' },
  { kind: 'invisible_wall', label: 'Parede invisível' },
  { kind: 'ethereal_wall', label: 'Parede etérea' },
  { kind: 'window', label: 'Janela' },
  { kind: 'one_way', label: 'Mão única' },
  { kind: 'door', label: 'Porta' },
  { kind: 'secret_door', label: 'Porta secreta' },
];

const WALL_TOOLS: readonly { id: Exclude<WallTool, 'none'>; label: string; title: string }[] = [
  { id: 'wall', label: 'Parede', title: 'Parede sólida (bloqueia movimento, luz e visão)' },
  { id: 'terrain_wall', label: 'Terreno', title: 'Parede de terreno (bloqueia movimento; permite ver a face, bloqueia o que está atrás)' },
  { id: 'invisible_wall', label: 'Invisível', title: 'Parede invisível (bloqueia movimento; permite luz e visão)' },
  { id: 'ethereal_wall', label: 'Etérea', title: 'Parede etérea (permite movimento; bloqueia luz e visão)' },
  { id: 'window', label: 'Janela', title: 'Janela (bloqueia movimento; permite luz e visão)' },
  { id: 'one_way', label: 'Mão única', title: 'Parede direcional (permite ver/passar pelo lado da seta; bloqueia pelo outro)' },
  { id: 'door', label: 'Porta', title: 'Porta clicável (bloqueia quando fechada; jogadores próximos podem abrir)' },
  { id: 'secret_door', label: 'Secreta', title: 'Porta secreta (parece parede comum aos jogadores até o mestre abrir)' },
  { id: 'convert', label: 'Alterar tipo', title: 'Escolha o novo tipo e clique em um segmento existente para convertê-lo' },
  { id: 'flip', label: 'Inverter seta', title: 'Clique em uma parede de mão única existente para inverter sua direção' },
  { id: 'height', label: 'Editar altura', title: 'Defina a altura em pés e clique numa parede sólida ou de terreno' },
  { id: 'erase', label: 'Apagar', title: 'Clicar em um segmento existente para removê-lo' },
];

export function WallHudControls({
  map,
  wallTool,
  wallHeightFeet,
  convertWallKind,
  onWallHeightFeet,
  onConvertWallKind,
  onWallTool,
  onError,
}: Props) {
  const doors = map.walls.filter((w) => wallIsDoor(w));
  const wallCount = map.walls.filter((w) => !wallIsDoor(w)).length;
  const oneWayCount = map.walls.filter((w) => w.kind === 'one_way').length;
  const manualCount = map.walls.filter((w) => w.source === 'manual').length;
  const anyClosedDoor = doors.some((d) => !d.open);

  const toggleAllDoors = (): void => {
    void sendIntent({ kind: 'door.set_all', data: { mapId: map.id, open: anyClosedDoor } }).then(onError);
  };

  const hintText =
    wallTool === 'convert'
      ? 'Clique em qualquer segmento no mapa para alterar o tipo sem apagar nem redesenhar; Esc sai.'
      : wallTool === 'flip'
        ? oneWayCount > 0
          ? `Clique em uma parede de mão única no mapa (${oneWayCount} ${oneWayCount === 1 ? 'disponível' : 'disponíveis'}) para inverter a seta; Esc sai.`
          : 'Nenhuma parede de mão única neste mapa ainda. Desenhe uma ou converta uma parede existente.'
        : wallTool === 'height'
          ? 'Informe a altura em pés acima (0 remove) e clique numa parede sólida ou de terreno; Esc sai.'
          : wallTool === 'erase'
            ? 'Clique em qualquer segmento existente no mapa para apagá-lo; Esc sai.'
            : 'Arraste para traçar livremente (ímã nos cantos/pontas; segure Shift para soltar o ímã); clique em portas; Esc sai.';

  return (
    <div className="fog-popover wall-popover" role="group" aria-label="Controles de paredes e portas">
      <div className="fog-popover-row">
        <span className="ruler-hint">Segmentos</span>
        <div className="map3d-hud-group" role="group" aria-label="Ferramenta de paredes e portas" style={{ flexWrap: 'wrap' }}>
          {WALL_TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={wallTool === t.id ? 'active' : ''}
              aria-pressed={wallTool === t.id}
              title={t.title}
              onClick={() => {
                onWallTool(wallTool === t.id ? 'none' : t.id);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {wallTool === 'convert' && (
        <label className="fog-popover-row">
          Novo tipo ao clicar
          <select
            aria-label="Novo tipo de parede"
            value={convertWallKind}
            onChange={(event) => {
              onConvertWallKind(event.target.value as WallKind);
            }}
          >
            {WALL_KIND_OPTIONS.map((opt) => (
              <option key={opt.kind} value={opt.kind}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {(wallTool === 'wall' || wallTool === 'terrain_wall' || wallTool === 'height') && (
        <label className="fog-popover-row">
          {wallTool === 'height' ? 'Altura da parede existente (ft)' : 'Altura da nova parede (ft)'}
          <input
            type="number"
            min={0}
            max={200}
            step={1}
            placeholder={wallTool === 'height' ? '0 para remover' : 'Sem escalada'}
            value={wallHeightFeet ?? ''}
            onChange={(event) => {
              const height = event.target.valueAsNumber;
              onWallHeightFeet(Number.isFinite(height) ? Math.min(200, Math.max(0, Math.trunc(height))) : undefined);
            }}
          />
        </label>
      )}
      <div className="fog-popover-row">
        <span className="hint">
          {wallCount} paredes · {doors.length} portas
        </span>
        {doors.length > 0 && (
          <button type="button" onClick={toggleAllDoors}>
            {anyClosedDoor ? 'Abrir portas' : 'Fechar portas'}
          </button>
        )}
        {map.scene3d !== null && (
          <button
            type="button"
            title="Recalcula as paredes automáticas a partir dos modelos 3D (mantém paredes manuais)"
            onClick={() => {
              if (!map.scene3d) return;
              void sendIntent({
                kind: 'map.update',
                data: { mapId: map.id, scene3d: map.scene3d },
              }).then(onError);
            }}
          >
            Reextrair 3D
          </button>
        )}
        <button
          type="button"
          disabled={manualCount === 0}
          onClick={() =>
            void sendIntent({
              kind: 'wall.replace',
              data: { mapId: map.id, scope: 'manual', walls: [] },
            }).then(onError)
          }
        >
          Limpar manuais
        </button>
      </div>

      <p className="hint" style={{ margin: 0, fontSize: '0.74rem' }}>
        {hintText}
      </p>
    </div>
  );
}
