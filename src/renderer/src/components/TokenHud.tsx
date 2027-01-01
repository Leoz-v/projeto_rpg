import { canUseSheet } from '../../../shared/sheet-access';
import type { HudAnchor } from '../canvas/map-hud';
import { MapHudDialog } from './MapHudDialog';
import { useId, useState } from 'react';
import {
  VISION_MODES,
  type SelectableVisionModeId,
  type ToggleableVisionStatus,
  type VisionProfile,
} from 'rules-engine/vision';
import type { TableView } from '../../../shared/ipc';
import type { CreatureTarget, IntentData, Token } from '../../../shared/protocol';
import { combatantOptions, tokenConditions } from '../canvas/conditions';
import { normalizeRotation } from '../canvas/geometry';
import { isTokenDead, tokenHealth } from '../canvas/health';
import { formatLength, formatLengthNumber, useMeasurements } from '../store/measurements';
import { sendIntent } from '../store/table';
import { ConditionsControl } from './Conditions';
import { TokenConcentration } from './Concentration';
import { DismissSummon } from './Summons';
import { MountControls } from './Mounts';
import { TokenEffects } from './TokenEffects';
import { TokenLookEditor } from './TokenLookEditor';
import { TokenMiniatureEditor } from './TokenMiniatureEditor';
import { HitPointsControl, HitPointsSummary } from './HitPoints';

/**
 * HUD flutuante de um token (aberta com clique direito no token):
 * controles rápidos de alvo, elevação, rotação, PV, condições e ficha.
 */

interface Props {
  view: TableView;
  token: Token;
  visionProfile?: VisionProfile | undefined;
  maxima: Record<string, number>;
  anchor: HudAnchor;
  isTargeted: boolean;
  onToggleTarget: (tokenId: string) => void;
  onOpenSheet: (tokenId: string) => void;
  onClose: () => void;
}

const QUICK_VISION_STATUSES: readonly { readonly status: ToggleableVisionStatus; readonly label: string; readonly hint?: string }[] = [
  { status: 'inaudible', label: 'Inaudível', hint: 'Impede a detecção por audição (silêncio ou furtividade adjudicada). Não bloqueia visão ou outros sentidos.' },
  { status: 'ethereal', label: 'Etéreo' },
  { status: 'burrowing', label: 'Escavando' },
  { status: 'burning', label: 'Em chamas' },
];

export function TokenHud({ view, token, visionProfile, maxima, anchor, isTargeted, onToggleTarget, onOpenSheet, onClose }: Props) {
  const { length: lengthUnit } = useMeasurements();
  const { state, info } = view;
  const isGm = info.role === 'gm';
  const canControl = isGm || token.ownerIds.includes(info.playerId) ||
    (token.characterId !== null && canUseSheet(state.characters[token.characterId], info.playerId));
  // Quem invocou também dispensa a criatura (nota 0119).
  const by = token.summon?.by;
  const summonerOwner = by !== undefined && 'characterId' in by && canUseSheet(state.characters[by.characterId], info.playerId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [elevationMode, setElevationMode] = useState<'fly' | 'climb'>('fly');

  const [page, setPage] = useState<'general' | 'conditions' | 'vision' | 'look' | 'gm'>('general');
  const pageId = useId();
  const pages: { id: typeof page; label: string }[] = [
    { id: 'general', label: 'Geral' },
    { id: 'conditions', label: 'Condições' },
    ...(canControl ? [{ id: 'vision' as const, label: 'Visão' }, { id: 'look' as const, label: 'Aparência' }] : []),
    ...(isGm ? [{ id: 'gm' as const, label: 'Mestre' }] : []),
  ];
  const activePage = pages.some((item) => item.id === page) ? page : 'general';

  const target: CreatureTarget = token.characterId !== null ? { characterId: token.characterId } : { tokenId: token.id };
  const health = tokenHealth(token, state.characters, maxima);
  const conditions = tokenConditions(token, state.characters);
  const combatants = combatantOptions(state);

  const updateField = (patch: Omit<IntentData<'token.update'>, 'tokenId'>): void => {
    setBusy(true);
    void sendIntent({ kind: 'token.update', data: { tokenId: token.id, ...patch } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };

  const selectVisionMode = (mode: SelectableVisionModeId): void => {
    setBusy(true);
    void sendIntent({ kind: 'token.visionMode', data: { tokenId: token.id, visionMode: mode } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };

  const toggleVisionStatus = (status: ToggleableVisionStatus): void => {
    const active = !token.visionStatuses.includes(status);
    setBusy(true);
    void sendIntent({ kind: 'token.visionStatus', data: { tokenId: token.id, status, active } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };

  const selectableVisionModes = visionProfile?.selectableVisionModes ?? [];
  const activeVisionMode = visionProfile?.activeVisionMode ?? token.visionMode ?? 'darkvision';
  const hearingRange = visionProfile?.detectionModes?.hearing ?? 0;
  const hearingBlocked = visionProfile?.statuses?.some((s) =>
    s === 'deafened' || s === 'defeated' || s === 'petrified' || s === 'sleeping' || s === 'unconscious') ?? false;

  const adjustElevation = (delta: number): void => {
    const next = Math.max(-1000, Math.min(1000, token.elevation + delta));
    if (next !== token.elevation) updateField({ elevation: next, ...(isGm ? {} : { elevationMode }) });
  };

  const adjustRotation = (delta: number): void => {
    const next = normalizeRotation(token.rotation + delta);
    if (next !== token.rotation) updateField({ rotation: next });
  };

  const removeToken = (): void => {
    setBusy(true);
    void sendIntent({ kind: 'token.remove', data: { tokenId: token.id } }).then((refused) => {
      setBusy(false);
      if (refused) setError(refused);
      else onClose();
    });
  };

  return (
    <MapHudDialog label={`Controles rápidos de ${token.name}`} name={token.name} anchor={anchor} onClose={onClose} className="token-hud-editor">
      <div className="token-hud-actions">
        <button
          type="button"
          className={`secondary small ${isTargeted ? 'active' : ''}`}
          aria-pressed={isTargeted}
          onClick={() => {
            onToggleTarget(token.id);
          }}
        >
          {isTargeted ? 'Alvo ativo' : 'Marcar alvo'}
        </button>
        {(token.characterId !== null || token.monsterId !== null) && (
          <button
            type="button"
            className="secondary small"
            onClick={() => {
              onOpenSheet(token.id);
              onClose();
            }}
          >
            {token.characterId !== null ? 'Abrir ficha' : canControl ? 'Ver bloco' : 'Ver informações'}
          </button>
        )}
      </div>

      {health !== null && (
        <div className="token-hud-hp-row"><span>PV</span><HitPointsSummary health={health} /></div>
      )}
      <nav className="token-hud-pages" aria-label="Seções do token">
        {pages.map((item) => (
          <button key={item.id} type="button" className="secondary small"
            aria-pressed={activePage === item.id} aria-controls={pageId}
            onClick={() => { setPage(item.id); }}>
            {item.label}
          </button>
        ))}
      </nav>
      <div id={pageId} className="token-hud-content">
        <div hidden={activePage !== 'general'}>
          {canControl && (health !== null || (isGm && token.characterId === null)) && (
            <div className="token-hud-section">
              <HitPointsControl target={target} health={health} allowMax={isGm && token.characterId === null} />
            </div>
          )}

          {canControl && (
            <div className="token-hud-section">
              {!isGm && token.mounted === null && (
                <label className="token-hud-stepper">
                  <span>Movimento vertical</span>
                  <select
                    value={elevationMode}
                    disabled={busy}
                    onChange={(event) => { setElevationMode(event.target.value === 'climb' ? 'climb' : 'fly'); }}
                  >
                    <option value="fly">Voo</option>
                    <option value="climb">Escalada</option>
                  </select>
                </label>
              )}
              <div className="token-hud-stepper">
                <span>{isGm ? 'Elevação (mestre)' : 'Elevação'}</span>
                <div className="token-hud-stepper-controls">
                  <button type="button" className="secondary small" disabled={busy || (!isGm && token.mounted !== null)} onClick={() => { adjustElevation(-5); }}>
                    −{formatLengthNumber(5, lengthUnit)}
                  </button>
                  <strong>{formatLength(token.elevation, lengthUnit)}</strong>
                  <button type="button" className="secondary small" disabled={busy || (!isGm && token.mounted !== null)} onClick={() => { adjustElevation(5); }}>
                    +{formatLengthNumber(5, lengthUnit)}
                  </button>
                </div>
              </div>
              {!isGm && token.mounted !== null && <span className="hint">A montaria muda a elevação.</span>}
              <div className="token-hud-stepper">
                <span>Rotação</span>
                <div className="token-hud-stepper-controls">
                  <button type="button" className="secondary small" disabled={busy} onClick={() => { adjustRotation(-45); }}>
                    −45°
                  </button>
                  <strong>{token.rotation}°</strong>
                  <button type="button" className="secondary small" disabled={busy} onClick={() => { adjustRotation(45); }}>
                    +45°
                  </button>
                </div>
              </div>
            </div>
          )}
          <MountControls token={token} state={state} canControl={canControl} isGm={isGm} onError={setError} />

          {token.summon && (canControl || summonerOwner) && (
            <div className="token-hud-section">
              <p className="hint">
                Invocada: {token.summon.source}
                {token.summon.duration !== undefined ? ` · ${token.summon.duration}` : ''}
              </p>
              <DismissSummon token={token} onError={setError} />
            </div>
          )}

        </div>
        <div hidden={activePage !== 'conditions'}>
          <div className="token-hud-section">
            <ConditionsControl target={target} state={conditions} canEdit={canControl} combatants={combatants} />
            <TokenConcentration tokenId={token.id} current={token.concentration} canEdit={canControl} />
            <TokenEffects token={token} canEdit={canControl} />
          </div>

        </div>
        {canControl && <div hidden={activePage !== 'vision'}>
          <div className="token-hud-section">
            {selectableVisionModes.length >= 2 && (
              <div className="token-hud-stepper">
                <span>Visão</span>
                <div className="token-hud-stepper-controls">
                  {selectableVisionModes.map((modeId) => (
                    <button
                      key={modeId}
                      type="button"
                      className={`secondary small ${activeVisionMode === modeId ? 'active' : ''}`}
                      aria-pressed={activeVisionMode === modeId}
                      disabled={busy}
                      onClick={() => { selectVisionMode(modeId); }}
                    >
                      {VISION_MODES[modeId].labelPtBr}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {visionProfile && (
              <div className="token-hud-stepper">
                <span title="Alcance calculado pela Percepção Passiva, sujeito a obstáculos sonoros.">Audição</span>
                <strong>{hearingBlocked ? 'Indisponível' : hearingRange > 0 ? formatLength(hearingRange, lengthUnit) : 'Sem audição'}</strong>
              </div>
            )}
            <div className="token-hud-stepper">
              <span>Sentidos</span>
              <div className="token-hud-stepper-controls">
                {QUICK_VISION_STATUSES.map(({ status, label, hint }) => {
                  const isActive = token.visionStatuses.includes(status);
                  return (
                    <button
                      key={status}
                      type="button"
                      className={`secondary small ${isActive ? 'active' : ''}`}
                      aria-pressed={isActive}
                      disabled={busy}
                      title={hint}
                      onClick={() => { toggleVisionStatus(status); }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

        </div>}
        {canControl && activePage === 'look' && (
          <div>
            <TokenLookEditor key={`${token.image ?? ''}|${JSON.stringify(token.look ?? null)}`} token={token} busy={busy}
              onSave={(look) => { updateField({ look }); }} />
            {isGm && (
              <TokenMiniatureEditor key={`mini|${JSON.stringify(token.miniature ?? null)}`} token={token} busy={busy}
                onSave={(miniature) => { updateField({ miniature }); }} onError={setError} />
            )}
          </div>
        )}
        {isGm && <div hidden={activePage !== 'gm'}>
          <div className="token-hud-section">
            <label className="check">
              <input
                type="checkbox"
                checked={token.hidden}
                onChange={(e) => {
                  void sendIntent({ kind: 'token.hidden', data: { tokenId: token.id, hidden: e.target.checked } }).then(setError);
                }}
              />
              Oculto dos jogadores
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={isTokenDead(token, state.characters)}
                onChange={(e) => {
                  void sendIntent({ kind: 'token.dead', data: { tokenId: token.id, dead: e.target.checked } }).then(setError);
                }}
              />
              Morto
            </label>
          </div>

          <div className="token-hud-footer">
            <button type="button" className="link danger" disabled={busy} onClick={removeToken}>
              Remover token
            </button>
          </div>

        </div>}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </MapHudDialog>
  );
}
