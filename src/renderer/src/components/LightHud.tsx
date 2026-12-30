import { formatLength, lengthUnitLabel, useMeasurements } from '../store/measurements';
import type { HudAnchor } from '../canvas/map-hud';
import { MapHudDialog } from './MapHudDialog';
import { useState } from 'react';
import { DEFAULT_LIGHT_TINT_PERCENT, MAX_LIGHT_TINT_PERCENT, type ExtractedPropLight, type GameMap, type PropLightSettings } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { LightColorSwatches } from './LightColorSwatches';
import { adjustLightRadii, createLatestSaveQueue, type LightRadii, type LightRadiusField } from './light-radius';
import type { LightHudTarget } from './lighting-hud-helpers';

interface Props {
  map: GameMap;
  target: LightHudTarget;
  bakedPropLights: readonly ExtractedPropLight[];
  anchor: HudAnchor;
  onClose: () => void;
}

export function LightHud({ map, target, bakedPropLights, anchor, onClose }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState(true);
  const [tintDraft, setTintDraft] = useState<number | null>(null);
  const [tintQueue] = useState(() => createLatestSaveQueue<number>());
  useMeasurements();
  const [radiusDraft, setRadiusDraft] = useState<LightRadii | null>(null);
  const [radiusStatus, setRadiusStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [radiusError, setRadiusError] = useState<string | null>(null);
  const [radiusQueue] = useState(() => createLatestSaveQueue<LightRadii>());
  const light = target.kind === 'runtime' ? map.lights.find((l) => l.id === target.id) : undefined;
  const prop = target.kind === 'prop' ? bakedPropLights.find((p) => p.id === target.id) : undefined;
  if (target.mapId !== map.id || (!light && !prop)) return null;

  const name = light?.name ?? prop?.name ?? 'Luz';
  const propSettings = prop ? map.propLightSettings?.[prop.id] : undefined;
  const editable = light ?? (prop ? {
    kind: 'light' as const,
    color: propSettings?.color ?? prop.color,
    tintStrength2d: propSettings?.tintStrength2d,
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
    } catch {
      setError('Não foi possível atualizar a fonte de luz.');
    } finally {
      setBusy(false);
    }
  };
  const radii = radiusDraft ?? editable;
  const tintStrength = tintDraft ?? editable?.tintStrength2d ?? DEFAULT_LIGHT_TINT_PERCENT;
  const changeTintStrength = (value: number): void => {
    setTintDraft(value);
    setError(null);
    tintQueue.submit(value, (tintStrength2d) => {
      const request: Parameters<typeof sendIntent>[0] = light
        ? { kind: 'light.update', data: { mapId: map.id, lightId: light.id, tintStrength2d } }
        : { kind: 'map_prop_light.update', data: { mapId: map.id, propLightId: target.id, settings: { tintStrength2d } } };
      return sendIntent(request).catch(() => 'Não foi possível salvar a intensidade da luz.');
    }, (message) => {
      setError(message);
      setTintDraft(null);
    });
  };
  const saveRadii = (next: LightRadii): void => {
    setRadiusDraft(next);
    setRadiusStatus('saving');
    setRadiusError(null);
    radiusQueue.submit(next, (values) => {
      if (light?.kind === 'darkness') {
        return sendIntent({ kind: 'light.update', data: { mapId: map.id, lightId: light.id, darknessFeet: values.darknessFeet } });
      }
      const settings = { brightFeet: values.brightFeet, dimFeet: values.dimFeet };
      if (light) return sendIntent({ kind: 'light.update', data: { mapId: map.id, lightId: light.id, ...settings } });
      return sendIntent({ kind: 'map_prop_light.update', data: { mapId: map.id, propLightId: target.id, settings } });
    }, (message) => {
      setRadiusError(message);
      setRadiusStatus(message === null ? 'saved' : 'failed');
      if (message === null) setRadiusDraft(null);
    });
  };
  const changeRadius = (field: LightRadiusField, value: number): void => {
    if (!radii) return;
    saveRadii(adjustLightRadii(radii, field, value, linked));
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
    <MapHudDialog className="light-hud" label={`Controles de luz: ${name}`} name={name} anchor={anchor} onClose={onClose}>
      <div className="token-hud-actions">
        <button type="button" className="secondary small" disabled={busy} onClick={toggle}>
          {enabled ? 'Apagar' : propState === 'removed' && prop ? 'Restaurar e acender' : 'Acender'}
        </button>
        <span className="hint">{enabled ? 'Acesa' : prop && propState === 'removed' ? 'Removida' : 'Apagada'}</span>
      </div>
      {editable && radii && (
        <div className="token-hud-section light-hud-settings">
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
              <label className="light-hud-range">
                <span>Intensidade da luz <strong>{tintStrength.toFixed(1).replace('.', ',')}%</strong></span>
                <input type="range" min={0} max={MAX_LIGHT_TINT_PERCENT} step={0.1}
                  aria-label="Intensidade da luz" aria-valuetext={`${tintStrength}%`}
                  value={tintStrength} onChange={(e) => { changeTintStrength(e.currentTarget.valueAsNumber); }} />
              </label>
              <button type="button" className="secondary small" disabled={tintStrength === DEFAULT_LIGHT_TINT_PERCENT}
                onClick={() => { changeTintStrength(DEFAULT_LIGHT_TINT_PERCENT); }}>Restaurar intensidade padrão</button>
              <small className="hint">Ajusta a intensidade visual da luz nos mapas 2D e 3D, sem mudar o alcance ou a visão.</small>
              <div className="light-hud-effect">
                <span>Oscilação da luz</span>
                <button type="button" className="secondary small" aria-pressed={editable.flicker} disabled={busy}
                  onClick={() => { update({ flicker: !editable.flicker }); }}>
                  {editable.flicker ? 'Chama oscilante' : 'Luz constante'}
                </button>
                <small className="hint">Simula a variação de intensidade de uma chama.</small>
              </div>
            </>
          )}
          <div className="light-hud-ranges" role="group" aria-label="Alcance da iluminação">
            <div className="light-hud-range-header">
              <strong>Alcance ({lengthUnitLabel()})</strong>
              {editable.kind === 'light' && (
                <button type="button" className="secondary small light-hud-link" aria-pressed={linked}
                  aria-label="Vincular alcances" onClick={() => { setLinked((current) => !current); }}>
                  {linked ? 'Vinculados' : 'Independentes'}
                </button>
              )}
            </div>
            {editable.kind === 'light' && (
              <small className="hint">{linked
                ? 'Ajustar um alcance define o mesmo valor para o outro.'
                : 'Ajuste os dois alcances separadamente.'}</small>
            )}
            {(editable.kind === 'light' ? [
              { field: 'brightFeet' as const, label: `Luz clara (${lengthUnitLabel()})` },
              { field: 'dimFeet' as const, label: `Penumbra (${lengthUnitLabel()})` },
            ] : [{ field: 'darknessFeet' as const, label: `Escuridão (${lengthUnitLabel()})` }]).map(({ field, label }) => (
              <label className="light-hud-range" key={field}>
                <span>{label} <strong>{formatLength(radii[field])}</strong></span>
                <input type="range" min={0} max={300} step={1}
                  aria-label={label} aria-valuetext={formatLength(radii[field])}
                  value={radii[field]} onChange={(e) => { changeRadius(field, e.currentTarget.valueAsNumber); }} />
              </label>
            ))}
            {editable.kind === 'light' && <small className="hint">Alcance total: {formatLength(radii.brightFeet + radii.dimFeet)} (luz clara + penumbra)</small>}
            <div className="light-hud-save-status" role="status" aria-live="polite">
              {radiusStatus === 'saving' ? 'Salvando alcances…' : radiusStatus === 'saved' ? 'Alcances salvos' : radiusStatus === 'failed' ? 'Alcances não salvos' : 'Os alcances são salvos automaticamente.'}
            </div>
            {radiusError && (
              <div className="light-hud-retry">
                <p role="alert" className="error">{radiusError}</p>
                <button type="button" className="secondary small" onClick={() => { saveRadii(radii); }}>Tentar salvar novamente</button>
              </div>
            )}
          </div>
        </div>
      )}
      {prop && <p className="hint">Luz do mapa · Ajustes da sessão</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {(light || propState !== 'removed') && (
        <div className="token-hud-footer">
          <button type="button" className="link danger" disabled={busy} onClick={remove}>Remover fonte de luz</button>
        </div>
      )}
    </MapHudDialog>
  );
}
