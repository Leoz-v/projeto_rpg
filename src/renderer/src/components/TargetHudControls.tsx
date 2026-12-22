import type { ChangeEvent } from 'react';
import type { PipPosition, ReleaseBehavior, ReticleStyle, TargetingMode, TargetingSettings } from '../canvas/targeting';

/**
 * Painel flutuante de mira de tokens na HUD do mapa (compartilhado entre 2D e 3D):
 * modo de clique, comportamento de seleção (padrão / fixo), mira por gabarito de
 * área, estilo/cor/imagem do retículo e indicadores (pips/retratos) de outros jogadores.
 */

interface Props {
  settings: TargetingSettings;
  targetCount?: number;
  section?: 'aim' | 'indicators';
  isGm: boolean;
  onChange: (next: TargetingSettings) => void;
  onClearTargets?: () => void;
}

const MODES: readonly { id: TargetingMode; label: string; title: string }[] = [
  { id: 'default', label: 'Padrão', title: 'Mirar apenas pelo duplo clique direito ou HUD do token' },
  { id: 'alt-click', label: 'Alt+Clique', title: 'Mirar tokens com Alt+Clique esquerdo (Shift para múltiplos)' },
  {
    id: 'always',
    label: 'Sempre mirar',
    title: 'Para jogadores: clique esquerdo em token alheio mira automaticamente (Alt+Clique nos próprios)',
  },
];

const RELEASE_MODES: readonly { id: ReleaseBehavior; label: string; title: string }[] = [
  { id: 'standard', label: 'Padrão', title: 'Novo alvo substitui os anteriores (segure Shift para acumular)' },
  { id: 'sticky', label: 'Fixo', title: 'Cada clique alterna o alvo sem soltar os outros (segure Shift para substituir)' },
];

const RETICLE_STYLES: readonly { id: ReticleStyle; label: string }[] = [
  { id: 'default', label: 'Setas padrão' },
  { id: 'crosshair1', label: 'Mira 1' },
  { id: 'crosshair2', label: 'Mira 2' },
  { id: 'bullseye1', label: 'Alvo 1' },
  { id: 'bullseye2', label: 'Alvo 2' },
  { id: 'better-target', label: 'Mira aprimorada' },
  { id: 'custom-image', label: 'Imagem personalizada' },
];

const PIP_POSITIONS: readonly { id: PipPosition; label: string }[] = [
  { id: 'topleft', label: 'Topo esquerda' },
  { id: 'topright', label: 'Topo direita' },
  { id: 'bottomleft', label: 'Base esquerda' },
  { id: 'bottomright', label: 'Base direita' },
  { id: 'centertop', label: 'Topo centro' },
  { id: 'centerbottom', label: 'Base centro' },
];

export function TargetHudControls({ settings, targetCount, isGm, onChange, onClearTargets, section }: Props) {
  const update = (patch: Partial<TargetingSettings>): void => {
    onChange({ ...settings, ...patch });
  };

  const handleCustomImageFile = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        update({ customImageUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className={section ? "fog-popover settings-targeting" : "fog-popover"} role="group" aria-label="Controles de mira de tokens">
      {onClearTargets && <p className="ruler-hint">Fora de combate, use Ctrl ou ⌘ + clique em um ponto livre e visível para sinalizá-lo ao grupo.</p>}
      {section !== 'indicators' && <>
      <div className="fog-popover-row">
        <span className="ruler-hint">Modo</span>
        <div className="map3d-hud-group" role="group" aria-label="Modo de mira">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className={settings.mode === m.id ? 'active' : ''}
              aria-pressed={settings.mode === m.id}
              title={m.title}
              onClick={() => {
                update({ mode: m.id });
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
        {onClearTargets && <button
          type="button"
          disabled={!targetCount}
          title="Limpar todos os alvos marcados (Alt+C)"
          onClick={onClearTargets}
        >
          Limpar alvos ({targetCount})
        </button>}
      </div>

      <div className="fog-popover-row">
        <span className="ruler-hint">Seleção</span>
        <div className="map3d-hud-group" role="group" aria-label="Comportamento ao mirar">
          {RELEASE_MODES.map((r) => (
            <button
              key={r.id}
              type="button"
              className={settings.releaseBehavior === r.id ? 'active' : ''}
              aria-pressed={settings.releaseBehavior === r.id}
              title={r.title}
              onClick={() => {
                update({ releaseBehavior: r.id });
              }}
            >
              {r.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={settings.templateTargeting ? 'active' : ''}
          aria-pressed={settings.templateTargeting}
          title="Alt+Clique em um gabarito de área no mapa mira todos os tokens dentro dele"
          onClick={() => {
            update({ templateTargeting: !settings.templateTargeting });
          }}
        >
          Mirar por área
        </button>
        {isGm && settings.mode === 'always' && (
          <span className="ruler-hint" title="O modo Sempre mirar vale só para jogadores; o mestre usa Alt+Clique">
            (Mestre: Alt+Clique)
          </span>
        )}
      </div>

      <div className="fog-popover-row">
        <span className="ruler-hint">Retículo</span>
        <select
          aria-label="Estilo do retículo"
          value={settings.indicatorStyle}
          onChange={(e) => {
            update({ indicatorStyle: e.target.value as ReticleStyle });
          }}
        >
          {RETICLE_STYLES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <label className="fog-hud-vision" title="Cor personalizada do retículo (vazio = cor por disposição)">
          Cor
          <input
            type="color"
            value={settings.indicatorColor || '#ff9829'}
            disabled={settings.usePlayerColor}
            onChange={(e) => {
              update({ indicatorColor: e.target.value });
            }}
          />
        </label>
        {settings.indicatorColor && !settings.usePlayerColor && (
          <button
            type="button"
            title="Voltar à cor automática por disposição do token"
            onClick={() => {
              update({ indicatorColor: '' });
            }}
          >
            Auto
          </button>
        )}
        <button
          type="button"
          className={settings.usePlayerColor ? 'active' : ''}
          aria-pressed={settings.usePlayerColor}
          title="Usar a cor do seu jogador no retículo de mira"
          onClick={() => {
            update({ usePlayerColor: !settings.usePlayerColor });
          }}
        >
          Cor do jogador
        </button>
      </div>

      {settings.indicatorStyle === 'custom-image' && (
        <div className="fog-popover-row">
          <span className="ruler-hint">Imagem</span>
          <label className="fog-hud-vision" title="Escolher imagem personalizada para o retículo">
            <input type="file" accept="image/*" onChange={handleCustomImageFile} />
          </label>
          <label className="fog-hud-vision" title="Escala da imagem personalizada em relação ao token">
            Escala
            <input
              type="number"
              min={0.1}
              max={3}
              step={0.1}
              value={settings.customImageScale}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) update({ customImageScale: Math.min(3, Math.max(0.1, v)) });
              }}
            />
          </label>
          {settings.customImageUrl && (
            <button
              type="button"
              onClick={() => {
                update({ customImageUrl: '' });
              }}
            >
              Remover
            </button>
          )}
        </div>
      )}

      </>}
      {section !== 'aim' && <>
      <div className="fog-popover-row">
        <span className="ruler-hint">Indicadores</span>
        <button
          type="button"
          className={settings.portraitPips ? 'active' : ''}
          aria-pressed={settings.portraitPips}
          title="Mostrar retratos dos personagens em vez de bolinhas coloridas quando outros jogadores miram um token"
          onClick={() => {
            update({ portraitPips: !settings.portraitPips });
          }}
        >
          Retratos
        </button>
        {settings.portraitPips && (
          <button
            type="button"
            className={settings.useTokenImage ? 'active' : ''}
            aria-pressed={settings.useTokenImage}
            title="Usar a imagem do token em vez do retrato da ficha nos indicadores"
            onClick={() => {
              update({ useTokenImage: !settings.useTokenImage });
            }}
          >
            Usar token
          </button>
        )}
        <select
          aria-label="Posição dos indicadores"
          value={settings.pipPosition}
          onChange={(e) => {
            update({ pipPosition: e.target.value as PipPosition });
          }}
        >
          {PIP_POSITIONS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={settings.insidePips ? 'active' : ''}
          aria-pressed={settings.insidePips}
          title="Manter os indicadores dentro da borda do token"
          onClick={() => {
            update({ insidePips: !settings.insidePips });
          }}
        >
          Dentro
        </button>
      </div>

      {settings.portraitPips && (
        <div className="fog-popover-row">
          <label className="fog-hud-vision" title="Raio do indicador em unidades do token">
            Tam.
            <input
              type="number"
              min={4}
              max={40}
              step={1}
              value={settings.pipSize}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) update({ pipSize: Math.min(40, Math.max(4, v)) });
              }}
            />
          </label>
          <label className="fog-hud-vision" title="Distância entre indicadores">
            Espaço
            <input
              type="number"
              min={4}
              max={60}
              step={1}
              value={settings.pipOffset}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) update({ pipOffset: Math.min(60, Math.max(4, v)) });
              }}
            />
          </label>
          <label className="fog-hud-vision" title="Escala da imagem dentro do indicador">
            Img
            <input
              type="number"
              min={0.25}
              max={3}
              step={0.05}
              value={settings.pipImgScale}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) update({ pipImgScale: Math.min(3, Math.max(0.25, v)) });
              }}
            />
          </label>
          <label className="fog-hud-vision" title="Espessura da borda do indicador">
            Borda
            <input
              type="number"
              min={0}
              max={10}
              step={1}
              value={settings.borderThickness}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) update({ borderThickness: Math.min(10, Math.max(0, v)) });
              }}
            />
          </label>
          <label className="fog-hud-vision" title="Deslocamento horizontal em unidades">
            X
            <input
              type="number"
              min={-50}
              max={50}
              step={1}
              value={settings.pipOffsetX}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) update({ pipOffsetX: Math.min(50, Math.max(-50, v)) });
              }}
            />
          </label>
          <label className="fog-hud-vision" title="Deslocamento vertical em unidades">
            Y
            <input
              type="number"
              min={-50}
              max={50}
              step={1}
              value={settings.pipOffsetY}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) update({ pipOffsetY: Math.min(50, Math.max(-50, v)) });
              }}
            />
          </label>
        </div>
      )}
      </>}
    </div>
  );
}
