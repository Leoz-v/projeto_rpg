import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { spaceSquares } from 'rules-engine/space';
import {
  type LightPreset,
  type MapEnvironment,
  SRD_LIGHT_GEAR_PRESETS,
  SRD_LIGHT_SPELL_PRESETS,
  type TimeOfDay,
} from 'rules-engine/vision';
import {
  type AmbientLight,
  type ExtractedPropLight,
  type GameMap,
  LIGHT_INTERACT_CELLS,
  type LightAttachment,
  type NewMapLightSource,
  type MapLightSource,
  type SessionState,
  type Token,
  WORLD_UNITS_PER_CELL,
} from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import type { LightPlacementRequest } from './use-light-placement';
import { LightColorSwatches } from './LightColorSwatches';
import {
  AMBIENT_OVERRIDE_LABELS,
  buildCustomLightInput,
  buildLightInputFromPreset,
  ENVIRONMENT_LABELS,
  TIME_OF_DAY_LABELS,
} from './lighting-hud-helpers';

/**
 * Painel flutuante de iluminação, horário, fontes portáteis, magias e tochas 3D
 * na HUD do mapa (compartilhado entre 2D e 3D; jogadores e mestre).
 */

interface Props {
  map: GameMap;
  isGm: boolean;
  playerId: string;
  selectedToken: Token | null;
  tokens: readonly Token[];
  characters: SessionState['characters'];
  bakedPropLights: readonly ExtractedPropLight[];
  pendingPlacement: LightPlacementRequest | null;
  onStartPlacement: (request: LightPlacementRequest) => void;
  onCancelPlacement: () => void;
  onError: (message: string | null) => void;
}

const GEAR_PRESET_IDS = new Set(['torch', 'hooded_lantern', 'bullseye_lantern', 'candle']);
const GEAR_PRESETS = SRD_LIGHT_GEAR_PRESETS.filter((p) => GEAR_PRESET_IDS.has(p.id));
const ENVIRONMENTS: readonly MapEnvironment[] = ['exterior', 'interior'];
const TIMES: readonly TimeOfDay[] = ['day', 'dawn', 'dusk', 'twilight', 'night'];
const AMBIENT_OPTIONS: readonly ('auto' | AmbientLight)[] = ['auto', 'bright', 'dim', 'darkness'];

function controlsToken(token: Token, playerId: string, characters: SessionState['characters']): boolean {
  if (token.ownerIds.includes(playerId)) return true;
  return token.characterId !== null && characters[token.characterId]?.ownerId === playerId;
}

function lightRadiusLabel(light: MapLightSource): string {
  if (light.kind === 'darkness') return `${light.darknessFeet} ft escuridão`;
  return `${light.brightFeet}/${light.dimFeet} ft`;
}

const COLOR_COMMIT_DEBOUNCE_MS = 180;

function DebouncedColorInput({
  value,
  ariaLabel,
  title,
  onCommit,
}: {
  value: string;
  ariaLabel: string;
  title: string;
  onCommit: (nextColor: string) => void;
}) {
  const [draft, setDraft] = useState<{ base: string; value: string } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<string | null>(null);
  const onCommitRef = useRef(onCommit);
  useLayoutEffect(() => {
    onCommitRef.current = onCommit;
  });

  const flush = (): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const next = pendingRef.current;
    pendingRef.current = null;
    if (next !== null) {
      onCommitRef.current(next);
    }
  };

  useEffect(() => {
    return () => {
      flush();
    };
  }, []);

  const displayed = draft !== null && draft.base === value ? draft.value : value;

  return (
    <input
      type="color"
      aria-label={ariaLabel}
      title={title}
      value={displayed}
      onChange={(e) => {
        const next = e.target.value;
        setDraft({ base: value, value: next });
        pendingRef.current = next;
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          flush();
        }, COLOR_COMMIT_DEBOUNCE_MS);
      }}
      onBlur={() => {
        flush();
      }}
      style={{ width: '22px', height: '20px', padding: 0, border: 'none', background: 'none', cursor: 'pointer' }}
    />
  );
}

export function LightingHudControls({
  map,
  isGm,
  playerId,
  selectedToken,
  tokens,
  characters,
  bakedPropLights,
  pendingPlacement,
  onStartPlacement,
  onCancelPlacement,
  onError,
}: Props) {
  const canUseSelectedToken =
    selectedToken !== null &&
    selectedToken.mapId === map.id &&
    (isGm || controlsToken(selectedToken, playerId, characters));

  const [attachMode, setAttachMode] = useState<'token' | 'point'>(canUseSelectedToken ? 'token' : 'point');
  const [customName, setCustomName] = useState('Luz');
  const [customColor, setCustomColor] = useState('#ff9442');
  const [customBrightFeet, setCustomBrightFeet] = useState(20);
  const [customDimFeet, setCustomDimFeet] = useState(20);
  const [customFlicker, setCustomFlicker] = useState(false);

  const effectiveAttachMode: 'token' | 'point' =
    attachMode === 'token' && canUseSelectedToken ? 'token' : isGm ? 'point' : 'token';

  const ownedTokens = tokens.filter((t) => t.mapId === map.id && controlsToken(t, playerId, characters));
  const targetToken = canUseSelectedToken ? selectedToken : (ownedTokens[0] ?? null);

  const addLight = (name: string, build: (attach: LightAttachment) => NewMapLightSource): void => {
    const submit = (attach: LightAttachment): void => {
      void sendIntent({ kind: 'light.add', data: { mapId: map.id, light: build(attach) } }).then(onError);
    };
    if (isGm && effectiveAttachMode === 'point') {
      onStartPlacement({ label: `Adicionar ${name}`, place: submit });
    } else if (targetToken) {
      onCancelPlacement();
      submit({ kind: 'token', tokenId: targetToken.id });
    } else {
      onError('Selecione um token seu no mapa para aplicar a fonte de luz');
    }
  };

  const visibleLights = isGm
    ? map.lights
    : map.lights.filter((l) => {
        if (l.ownerId === playerId) return true;
        if (l.attach.kind === 'token') {
          const attachedTokenId = l.attach.tokenId;
          const holder = tokens.find((t) => t.id === attachedTokenId);
          return holder ? controlsToken(holder, playerId, characters) : false;
        }
        return false;
      });

  const visiblePropLights = isGm
    ? bakedPropLights
    : bakedPropLights.filter((prop) => {
        if (map.propLightOverrides[prop.id] === 'removed') return false;
        return ownedTokens.some((t) => {
          const side = spaceSquares(t.size);
          const cx = t.position.x / WORLD_UNITS_PER_CELL + side * 0.5;
          const cy = t.position.y / WORLD_UNITS_PER_CELL + side * 0.5;
          return Math.hypot(cx - prop.x, cy - prop.y) <= LIGHT_INTERACT_CELLS + 1 + side * 0.5;
        });
      });

  const spawnPreset = (preset: LightPreset): void => {
    let spellLink: { characterId: string; spellId: string } | undefined;
    if (preset.spellId && targetToken?.characterId) {
      const ch = characters[targetToken.characterId];
      if (ch?.concentration?.spellId === preset.spellId) {
        spellLink = { characterId: ch.id, spellId: preset.spellId };
      }
    }

    addLight(preset.name, (attach) => buildLightInputFromPreset(preset, attach, spellLink));
  };

  const spawnCustomLight = (): void => {
    addLight(customName.trim() || 'Luz', (attach) => buildCustomLightInput(
      {
        name: customName,
        color: customColor,
        brightFeet: customBrightFeet,
        dimFeet: customDimFeet,
        flicker: customFlicker,
      },
      attach,
    ));
  };

  // Recolhe a lista durante o posicionamento para não esconder o destino do clique.
  if (pendingPlacement) {
    return (
      <div className="fog-popover" role="group" aria-label="Posicionamento de luz">
        <div className="fog-popover-row" role="status">
          <span>{pendingPlacement.label}: clique no mapa (Esc cancela).</span>
          <button type="button" onClick={onCancelPlacement}>Cancelar</button>
        </div>
      </div>
    );
  }

  return (
    <div className="fog-popover lighting-popover" role="group" aria-label="Controles de iluminação e fontes de luz">
      {isGm && (
        <>
          <div className="fog-popover-row">
            <span className="ruler-hint">Ambiente</span>
            <div className="map3d-hud-group" role="group" aria-label="Tipo de ambiente">
              {ENVIRONMENTS.map((env) => (
                <button
                  key={env}
                  type="button"
                  className={map.lighting.environment === env ? 'active' : ''}
                  aria-pressed={map.lighting.environment === env}
                  onClick={() => void sendIntent({ kind: 'lighting.config', data: { mapId: map.id, environment: env } }).then(onError)}
                >
                  {ENVIRONMENT_LABELS[env]}
                </button>
              ))}
            </div>
            <label className="fog-hud-vision">
              Sobreposição
              <select
                value={map.lighting.ambientOverride ?? 'auto'}
                onChange={(e) => {
                  const val = e.target.value;
                  const next: AmbientLight | null = val === 'auto' ? null : (val as AmbientLight);
                  void sendIntent({ kind: 'lighting.config', data: { mapId: map.id, ambientOverride: next } }).then(onError);
                }}
              >
                {AMBIENT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {AMBIENT_OVERRIDE_LABELS[opt]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="fog-popover-row">
            <span className="ruler-hint">Horário</span>
            <div className="map3d-hud-group" role="group" aria-label="Horário do dia">
              {TIMES.map((tod) => (
                <button
                  key={tod}
                  type="button"
                  className={map.lighting.timeOfDay === tod ? 'active' : ''}
                  aria-pressed={map.lighting.timeOfDay === tod}
                  disabled={map.lighting.environment === 'interior'}
                  title={map.lighting.environment === 'interior' ? 'O horário não afeta ambientes internos' : undefined}
                  onClick={() => void sendIntent({ kind: 'lighting.config', data: { mapId: map.id, timeOfDay: tod } }).then(onError)}
                >
                  {TIME_OF_DAY_LABELS[tod]}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      <div className="fog-popover-row">
        <span className="ruler-hint">Destino</span>
        {isGm ? (
          <div className="map3d-hud-group" role="group" aria-label="Destino da nova luz">
            <button
              type="button"
              className={effectiveAttachMode === 'token' ? 'active' : ''}
              disabled={!canUseSelectedToken}
              onClick={() => {
                onCancelPlacement();
                setAttachMode('token');
              }}
            >
              {targetToken ? `No token (${targetToken.name})` : 'Selecione um token'}
            </button>
            <button
              type="button"
              className={effectiveAttachMode === 'point' ? 'active' : ''}
              onClick={() => {
                setAttachMode('point');
              }}
            >
              Ponto no mapa (clique para posicionar)
            </button>
          </div>
        ) : (
          <span className="hint">{targetToken ? `Token: ${targetToken.name}` : 'Selecione seu token no mapa'}</span>
        )}
      </div>

      <div className="lighting-section">
        <div className="fog-popover-row">
          <span className="ruler-hint">Luz livre</span>
          <input
            type="color"
            aria-label="Cor da nova luz"
            value={customColor}
            onChange={(e) => {
              setCustomColor(e.target.value);
            }}
            style={{ width: '28px', height: '24px', padding: 0, border: 'none', background: 'none', cursor: 'pointer' }}
          />
          <input
            type="text"
            aria-label="Nome da nova luz"
            value={customName}
            maxLength={80}
            onChange={(e) => {
              setCustomName(e.target.value);
            }}
            style={{ width: '96px' }}
          />
          <label className="fog-hud-vision" title="Raio de luz clara (ft)">
            Clara
            <input
              type="number"
              min={0}
              max={300}
              step={5}
              value={customBrightFeet}
              onChange={(e) => {
                setCustomBrightFeet(Number(e.target.value));
              }}
              style={{ width: '50px' }}
            />
          </label>
          <label className="fog-hud-vision" title="Raio de penumbra (ft)">
            Pen.
            <input
              type="number"
              min={0}
              max={300}
              step={5}
              value={customDimFeet}
              onChange={(e) => {
                setCustomDimFeet(Number(e.target.value));
              }}
              style={{ width: '50px' }}
            />
          </label>
          <label className="fog-hud-vision" title="Oscilação de chama">
            <input
              type="checkbox"
              checked={customFlicker}
              onChange={(e) => {
                setCustomFlicker(e.target.checked);
              }}
            />
            Chama
          </label>
          <button
            type="button"
            disabled={!isGm && !targetToken}
            onClick={spawnCustomLight}
          >
            + Adicionar
          </button>
        </div>
        <LightColorSwatches color={customColor} onChange={setCustomColor} />
      </div>

      <div className="fog-popover-row lighting-preset-row">
        <span className="ruler-hint">Fontes</span>
        {GEAR_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            disabled={!isGm && !targetToken}
            onClick={() => {
              spawnPreset(preset);
            }}
          >
            + {preset.name}
          </button>
        ))}
      </div>

      <div className="fog-popover-row lighting-preset-row">
        <span className="ruler-hint">Magias</span>
        {SRD_LIGHT_SPELL_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            disabled={!isGm && !targetToken}
            onClick={() => {
              spawnPreset(preset);
            }}
          >
            + {preset.name}
          </button>
        ))}
      </div>

      {visibleLights.length > 0 && (
        <div className="lighting-section">
          <div className="fog-popover-row">
            <span className="ruler-hint">Luzes ativas ({visibleLights.length})</span>
          </div>
          <ul className="lighting-list">
            {visibleLights.map((l) => (
              <li key={l.id} className="lighting-item">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  {l.kind === 'light' && (
                    <DebouncedColorInput
                      ariaLabel={`Cor de ${l.name}`}
                      title="Editar cor da luz"
                      value={l.color}
                      onCommit={(nextColor) => {
                        void sendIntent({
                          kind: 'light.update',
                          data: { mapId: map.id, lightId: l.id, color: nextColor },
                        }).then(onError);
                      }}
                    />
                  )}
                  <span>
                    {l.name} <small className="hint">({lightRadiusLabel(l)})</small>
                    {isGm && l.attach.kind === 'point' && (
                      <small className="hint"> · ({l.attach.x}, {l.attach.y})</small>
                    )}
                  </span>
                </span>
                <span className="lighting-item-actions">
                  {isGm && l.attach.kind === 'point' && (
                    <button
                      type="button"
                      title="Escolher nova posição no mapa"
                      aria-label={`Mover ${l.name}`}
                      onClick={() => {
                        onStartPlacement({
                          label: `Mover ${l.name}`,
                          place: (attach) => {
                            void sendIntent({
                              kind: 'light.update',
                              data: { mapId: map.id, lightId: l.id, attach },
                            }).then(onError);
                          },
                        });
                      }}
                    >
                      Mover
                    </button>
                  )}
                  <button
                    type="button"
                    className={l.enabled ? 'active' : ''}
                    onClick={() => void sendIntent({ kind: 'light.toggle', data: { mapId: map.id, lightId: l.id } }).then(onError)}
                  >
                    {l.enabled ? 'Acesa' : 'Apagada'}
                  </button>
                  <button
                    type="button"
                    title="Remover fonte de luz"
                    onClick={() => void sendIntent({ kind: 'light.remove', data: { mapId: map.id, lightId: l.id } }).then(onError)}
                  >
                    ×
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {visiblePropLights.length > 0 && (
        <div className="lighting-section">
          <div className="fog-popover-row">
            <span className="ruler-hint">Tochas do mapa ({visiblePropLights.length})</span>
            {isGm && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const propLightIds = visiblePropLights
                      .filter((p) => map.propLightOverrides[p.id] !== 'off' && map.propLightOverrides[p.id] !== 'removed')
                      .map((p) => p.id);
                    if (propLightIds.length > 0) {
                      void sendIntent({
                        kind: 'map_prop_light.set_all',
                        data: { mapId: map.id, propLightIds, state: 'off' },
                      }).then(onError);
                    }
                  }}
                >
                  Apagar todas
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const propLightIds = visiblePropLights
                      .filter((p) => map.propLightOverrides[p.id] !== undefined)
                      .map((p) => p.id);
                    if (propLightIds.length > 0) {
                      void sendIntent({
                        kind: 'map_prop_light.set_all',
                        data: { mapId: map.id, propLightIds, state: 'on' },
                      }).then(onError);
                    }
                  }}
                >
                  Acender todas
                </button>
              </>
            )}
          </div>
          <ul className="lighting-list">
            {visiblePropLights.map((p) => {
              const st = map.propLightOverrides[p.id] ?? 'on';
              const color = map.propLightSettings?.[p.id]?.color ?? p.color;
              return (
                <li key={p.id} className="lighting-item">
                  <span>
                    {isGm && (
                      <DebouncedColorInput
                        ariaLabel={`Cor de ${p.name}`}
                        title="Editar cor da luz"
                        value={color}
                        onCommit={(nextColor) => {
                          void sendIntent({
                            kind: 'map_prop_light.update',
                            data: { mapId: map.id, propLightId: p.id, settings: { color: nextColor } },
                          }).then(onError);
                        }}
                      />
                    )}
                    {p.name} <small className="hint">({Math.round(p.x)}, {Math.round(p.y)})</small>
                  </span>
                  <span className="lighting-item-actions">
                    <button
                      type="button"
                      className={st === 'on' ? 'active' : ''}
                      onClick={() =>
                        void sendIntent({
                          kind: 'map_prop_light.set',
                          data: { mapId: map.id, propLightId: p.id, state: st === 'on' ? 'off' : 'on' },
                        }).then(onError)
                      }
                    >
                      {st === 'on' ? 'Acesa' : st === 'off' ? 'Apagada' : 'Removida'}
                    </button>
                    {isGm && st !== 'removed' && (
                      <button
                        type="button"
                        title="Remover tocha do mapa"
                        onClick={() =>
                          void sendIntent({
                            kind: 'map_prop_light.set',
                            data: { mapId: map.id, propLightId: p.id, state: 'removed' },
                          }).then(onError)
                        }
                      >
                        Remover
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
