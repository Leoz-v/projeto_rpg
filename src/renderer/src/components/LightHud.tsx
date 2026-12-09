import { useEffect, useState } from 'react';
import type { ExtractedPropLight, GameMap, Point, PropLightSettings } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { LightColorSwatches } from './LightColorSwatches';
import type { LightHudTarget } from './lighting-hud-helpers';

interface Props {
  map: GameMap;
  target: LightHudTarget;
  bakedPropLights: readonly ExtractedPropLight[];
  position: Point;
  onClose: () => void;
}

export function LightHud({ map, target, bakedPropLights, position, onClose }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const light = target.kind === 'runtime' ? map.lights.find((l) => l.id === target.id) : undefined;
  const prop = target.kind === 'prop' ? bakedPropLights.find((p) => p.id === target.id) : undefined;
  useEffect(() => {
    const close = (e: KeyboardEvent): void => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('keydown', close); };
  }, [onClose]);
  if (target.mapId !== map.id || (!light && !prop)) return null;

  const name = light?.name ?? prop?.name ?? 'Luz';
  const propSettings = prop ? map.propLightSettings?.[prop.id] : undefined;
  const editable = light ?? (prop ? {
    kind: 'light' as const,
    color: propSettings?.color ?? prop.color,
    brightFeet: propSettings?.brightFeet ?? prop.brightFeet,
    dimFeet: propSettings?.dimFeet ?? prop.dimFeet,
    flicker: propSettings?.flicker ?? prop.flicker,
    darknessFeet: 0,
  } : undefined);
  const update = (settings: PropLightSettings): void => {
    if (light) {
      void run({ kind: 'light.update', data: { mapId: map.id, lightId: light.id, ...settings } });
    } else if (prop) {
      void run({ kind: 'map_prop_light.update', data: { mapId: map.id, propLightId: prop.id, settings } });
    }
  };
  const propState = map.propLightOverrides[target.id] ?? 'on';
  const enabled = light ? light.enabled : propState === 'on';
  const run = async (request: Parameters<typeof sendIntent>[0]): Promise<void> => {
    setBusy(true);
    try {
      setError(await sendIntent(request));
    } finally {
      setBusy(false);
    }
  };
  // Igual ao seletor de cor da lista global: a fonte existente é atualizada no Host.
  const changeColor = (color: string): void => {
    if (!editable || editable.kind !== 'light' || editable.color.toLowerCase() === color.toLowerCase()) return;
    const intent: Parameters<typeof sendIntent>[0] = light
      ? { kind: 'light.update', data: { mapId: map.id, lightId: light.id, color } }
      : { kind: 'map_prop_light.update', data: { mapId: map.id, propLightId: target.id, settings: { color } } };
    void sendIntent(intent)
      .then(setError)
      .catch(() => { setError('Não foi possível alterar a cor da luz'); });
  };
  const toggle = (): void => {
    if (light) {
      void run({ kind: 'light.toggle', data: { mapId: map.id, lightId: light.id } });
    } else {
      void run({ kind: 'map_prop_light.set', data: { mapId: map.id, propLightId: target.id, state: enabled ? 'off' : 'on' } });
    }
  };
  const remove = (): void => {
    if (light) {
      void run({ kind: 'light.remove', data: { mapId: map.id, lightId: light.id } });
    } else {
      void run({ kind: 'map_prop_light.set', data: { mapId: map.id, propLightId: target.id, state: 'removed' } });
    }
  };

  return (
    <div className="token-hud light-hud" role="dialog" aria-label={`Controles de luz: ${name}`}
      style={{ left: `max(0px, min(${Math.round(position.x + 12)}px, calc(100% - 304px)))`, top: `max(0px, min(${Math.round(position.y - 24)}px, calc(100% - 310px)))` }}
      onPointerDown={(e) => { e.stopPropagation(); }}
      onWheel={(e) => { e.stopPropagation(); }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <header className="token-hud-header">
        <strong>{name}</strong>
        <button type="button" className="link" aria-label="Fechar HUD" onClick={onClose}>×</button>
      </header>
      <div className="token-hud-actions">
        <button type="button" className="secondary small" disabled={busy} onClick={toggle}>
          {enabled ? 'Apagar' : propState === 'removed' && prop ? 'Restaurar e acender' : 'Acender'}
        </button>
        <span className="hint">{enabled ? 'Acesa' : prop && propState === 'removed' ? 'Removida' : 'Apagada'}</span>
      </div>
      {editable && (
        <div className="token-hud-section">
          {editable.kind === 'light' && (
            <>
              <label className="token-hud-stepper">
                Cor
                <input
                  type="color"
                  aria-label={`Cor de ${name}`}
                  title="Editar cor da luz"
                  value={editable.color}
                  disabled={busy}
                  onChange={(e) => { changeColor(e.target.value); }}
                />
              </label>
              <LightColorSwatches color={editable.color} onChange={changeColor} disabled={busy} />
              <label className="check">
                <input type="checkbox" checked={editable.flicker} disabled={busy} onChange={(e) => {
                  update({ flicker: e.target.checked });
                }} />
                Chama
              </label>
            </>
          )}
          {(editable.kind === 'light' ? [
            { field: 'brightFeet' as const, label: 'Luz clara (ft)' },
            { field: 'dimFeet' as const, label: 'Penumbra (ft)' },
          ] : [{ field: 'darknessFeet' as const, label: 'Escuridão (ft)' }]).map(({ field, label }) => (
            <label className="token-hud-stepper" key={field}>
              {label}
              <input type="number" min={0} max={300} step={1} disabled={busy}
                key={editable[field]} defaultValue={editable[field]}
                onBlur={(e) => {
                  const value = e.currentTarget.valueAsNumber;
                  if (!Number.isInteger(value) || value < 0 || value > 300) {
                    e.currentTarget.value = String(editable[field]);
                  } else if (value !== editable[field]) {
                    if (field === 'darknessFeet') {
                      if (light) void run({ kind: 'light.update', data: { mapId: map.id, lightId: light.id, darknessFeet: value } });
                    } else {
                      update({ [field]: value });
                    }
                  }
                }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              />
            </label>
          ))}
        </div>
      )}
      {prop && <p className="hint">Luz do mapa · Ajustes da sessão</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {(light || propState !== 'removed') && (
        <div className="token-hud-footer">
          <button type="button" className="link danger" disabled={busy} onClick={remove}>Remover fonte de luz</button>
        </div>
      )}
    </div>
  );
}
