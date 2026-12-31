import { useState } from 'react';
import type { Token, TokenMiniature } from '../../../shared/protocol';

const FRESH: Omit<TokenMiniature, 'model'> = { scale: 100, rotation: 0, lift: 0 };

interface Props {
  token: Token;
  busy: boolean;
  onSave: (miniature: TokenMiniature | null) => void;
  onError: (message: string | null) => void;
}

function Slider({ label, unit, value, min, max, step, disabled, onChange }: {
  label: string; unit: string; value: number; min: number; max: number; step: number; disabled: boolean; onChange: (value: number) => void;
}) {
  return (
    <label className="token-look-field">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => { onChange(Number(e.target.value)); }} />
      <output>{value}{unit}</output>
    </label>
  );
}

/** Modelo 3D do token nos mapas 3D, só para o mestre (nota 0397). O resultado aparece no mapa ao salvar. */
export function TokenMiniatureEditor({ token, busy, onSave, onError }: Props) {
  const saved = token.miniature;
  const [draft, setDraft] = useState(saved ?? null);
  const [picking, setPicking] = useState(false);
  const disabled = busy || picking;
  const change = (patch: Partial<TokenMiniature>): void => { setDraft((mini) => (mini ? { ...mini, ...patch } : mini)); };
  const dirty = draft !== null && saved !== undefined &&
    (draft.scale !== saved.scale || draft.rotation !== saved.rotation || draft.lift !== saved.lift);

  const pick = async (): Promise<void> => {
    setPicking(true);
    onError(null);
    const result = await window.vtt.importModel();
    setPicking(false);
    if (!result.ok) onError(result.error.message);
    // Outro modelo tem outra frente e outro tamanho: começa do encaixe automático.
    else if (result.value) onSave({ ...FRESH, model: result.value.sha256 });
  };

  return (
    <section className="token-look token-miniature" aria-label="Miniatura 3D">
      <strong>Miniatura 3D</strong>
      <span className="hint">
        {saved ? 'Aparece nos mapas 3D. O tamanho já se ajusta à base.' : 'Nos mapas 3D, este token usa a peça padrão. Escolha um arquivo GLB de até 16 MiB para trocá-la.'}
      </span>
      <div className="token-look-buttons">
        <button type="button" className="secondary small" disabled={disabled} onClick={() => { void pick(); }}>
          {picking ? 'Carregando…' : saved ? 'Trocar modelo' : 'Escolher modelo'}
        </button>
        {saved && (
          <button type="button" className="secondary small" disabled={disabled} onClick={() => { onSave(null); }}>
            Remover miniatura
          </button>
        )}
      </div>
      {draft && saved && (
        <>
          <Slider label="Tamanho" unit="%" value={draft.scale} min={25} max={400} step={5} disabled={disabled} onChange={(scale) => { change({ scale }); }} />
          <Slider label="Giro" unit="°" value={draft.rotation} min={0} max={345} step={15} disabled={disabled} onChange={(rotation) => { change({ rotation }); }} />
          <Slider label="Altura" unit="%" value={draft.lift} min={-100} max={100} step={1} disabled={disabled} onChange={(lift) => { change({ lift }); }} />
          <div className="token-look-buttons">
            <button type="button" className="small" disabled={disabled || !dirty} onClick={() => { onSave(draft); }}>Salvar miniatura</button>
          </div>
        </>
      )}
    </section>
  );
}
