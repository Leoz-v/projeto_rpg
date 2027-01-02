import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { DEFAULT_TOKEN_BASE_FINISH, TokenBaseFinishSchema, type Token, type TokenBaseFinish, type TokenLook } from '../../../shared/protocol';
import { BASE_FINISHES, createBaseSurface, defaultBaseAccent } from '../canvas/token-base-finish';
import { DEFAULT_TOKEN_LOOK, paintTokenArtwork, resolveArtworkKind, TOKEN_ACCENTS } from '../canvas/token-frame';

const STYLES: Record<TokenLook['style'], string> = { auto: 'Automático', portrait: 'Retrato com moldura', ready: 'Arte pronta, inteira' };
const SHAPES: Record<TokenLook['shape'], string> = { circle: 'Redonda', square: 'Quadrada' };
const FRAMES: Record<TokenLook['frame'], string> = { classic: 'Clássica', thin: 'Fina', ornate: 'Ornamentada', none: 'Sem moldura' };

const PREVIEW_PX = 288;
/** A prévia mostra uma folga em volta do token: a arte pronta pode passar da área dele. */
const PREVIEW_TOKEN = 0.7;

const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
const clampOffset = (value: number): number => Math.max(-100, Math.min(100, Math.round(value)));
const sameLook = (a: TokenLook, b: TokenLook): boolean =>
  (a.baseFinish ?? DEFAULT_TOKEN_BASE_FINISH) === (b.baseFinish ?? DEFAULT_TOKEN_BASE_FINISH) &&
  (Object.keys(DEFAULT_TOKEN_LOOK) as (keyof TokenLook)[]).every((key) => a[key] === b[key]);

const finishGroups = new Map<string, TokenBaseFinish[]>();
for (const id of TokenBaseFinishSchema.options) {
  const [group] = BASE_FINISHES[id];
  const options = finishGroups.get(group) ?? [];
  options.push(id);
  finishGroups.set(group, options);
}

function BaseFinishField({ look, accent, onChange }: { look: TokenLook; accent: string; onChange: (id: TokenBaseFinish) => void }) {
  const id = look.baseFinish ?? DEFAULT_TOKEN_BASE_FINISH;
  const preview = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = preview.current?.getContext('2d');
    if (!ctx) return;
    const { canvas, ready } = createBaseSurface(id);
    let active = true;
    const draw = () => {
      if (active) ctx.drawImage(canvas, 0, 0);
    };
    draw();
    void ready.then(draw);
    return () => { active = false; };
  }, [id]);

  return (
    <label className="token-base-finish">
      <span>Base 3D</span>
      <select value={id} onChange={e => { onChange(e.target.value as TokenBaseFinish); }}>
        {[...finishGroups].map(([group, ids]) => (
          <optgroup key={group} label={group}>
            {ids.map(key => <option key={key} value={key}>{BASE_FINISHES[key][1]}</option>)}
          </optgroup>
        ))}
      </select>
      <span className={`token-base-sample ${look.shape}`} style={{ color: look.color ?? accent }} aria-hidden="true">
        <canvas ref={preview} width={256} height={256} />
      </span>
    </label>
  );
}

interface Props {
  token: Token;
  busy: boolean;
  /** `null` volta à aparência padrão. */
  onSave: (look: TokenLook | null) => void;
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (value: T) => void }) {
  return (
    <label className="token-look-field">
      <span>{label}</span>
      <select value={value} onChange={(e) => { onChange(e.target.value as T); }}>
        {(Object.keys(options) as T[]).map((id) => <option key={id} value={id}>{options[id]}</option>)}
      </select>
    </label>
  );
}

function Slider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return (
    <label className="token-look-field">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={1} value={value} onChange={(e) => { onChange(Number(e.target.value)); }} />
      <output>{value}%</output>
    </label>
  );
}

/** Enquadramento e moldura do token, com prévia. Só muda o mapa ao salvar (nota 0394). */
export function TokenLookEditor({ token, busy, onSave }: Props) {
  const saved = token.look ?? DEFAULT_TOKEN_LOOK;
  const [draft, setDraft] = useState<TokenLook>(saved);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const accent = css(token.ownerIds.length > 0 ? TOKEN_ACCENTS.player : TOKEN_ACCENTS.other);
  const kind = image ? resolveArtworkKind(draft, image) : 'portrait';
  const change = (patch: Partial<TokenLook>): void => { setDraft((look) => ({ ...look, ...patch })); };

  useEffect(() => {
    if (token.image === null) return;
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => { if (active) setImage(img); };
    img.src = `vtt-asset://${token.image}`;
    return () => { active = false; };
  }, [token.image]);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const side = PREVIEW_PX * PREVIEW_TOKEN;
    const margin = (PREVIEW_PX - side) / 2;
    ctx.clearRect(0, 0, PREVIEW_PX, PREVIEW_PX);
    ctx.save();
    ctx.translate(margin, margin);
    // A célula do mapa, como referência de tamanho.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, side, side);
    paintTokenArtwork(ctx, side, { look: draft, kind, image, accent: draft.color ?? accent, ink: '#14121c' });
    ctx.restore();
  }, [draft, image, kind, accent]);

  const startDrag = (e: PointerEvent<HTMLCanvasElement>): void => {
    if (!image || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, offsetX: draft.offsetX, offsetY: draft.offsetY };
  };
  const moveDrag = (e: PointerEvent<HTMLCanvasElement>): void => {
    if (!drag.current) return;
    const side = e.currentTarget.clientWidth * PREVIEW_TOKEN;
    change({
      offsetX: clampOffset(drag.current.offsetX + ((e.clientX - drag.current.x) / side) * 100),
      offsetY: clampOffset(drag.current.offsetY + ((e.clientY - drag.current.y) / side) * 100),
    });
  };
  const endDrag = (): void => { drag.current = null; };

  return (
    <div className="token-look">
      <div className="token-look-preview">
        <canvas ref={canvas} width={PREVIEW_PX} height={PREVIEW_PX} className={image ? 'movable' : ''} role="img" aria-label="Prévia do token"
          onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} />
        <span className="hint">{image ? 'Arraste a imagem para posicionar.' : token.image === null ? 'Este token não tem imagem.' : 'Sem prévia da imagem.'}</span>
      </div>
      {token.image !== null && <Choice label="Imagem" value={draft.style} options={STYLES} onChange={(style) => { change({ style }); }} />}
      {kind === 'portrait' && (
        <>
          <Choice label="Forma" value={draft.shape} options={SHAPES} onChange={(shape) => { change({ shape }); }} />
          <Choice label="Moldura" value={draft.frame} options={FRAMES} onChange={(frame) => { change({ frame }); }} />
          <label className="token-look-field">
            <span>Cor</span>
            <input type="color" value={draft.color ?? accent} onChange={(e) => { change({ color: e.target.value.toLowerCase() }); }} />
          </label>
        </>
      )}
      {token.image !== null && (
        <>
          <Slider label="Zoom" value={draft.zoom} min={50} max={300} onChange={(zoom) => { change({ zoom }); }} />
          <Slider label="Horizontal" value={draft.offsetX} min={-100} max={100} onChange={(offsetX) => { change({ offsetX }); }} />
          <Slider label="Vertical" value={draft.offsetY} min={-100} max={100} onChange={(offsetY) => { change({ offsetY }); }} />
        </>
      )}
      <BaseFinishField look={draft} accent={defaultBaseAccent(token.ownerIds.length > 0)} onChange={baseFinish => { change({ baseFinish }); }} />
      <div className="token-look-buttons">
        <button type="button" className="secondary small" disabled={busy || sameLook(draft, DEFAULT_TOKEN_LOOK)} onClick={() => { setDraft(DEFAULT_TOKEN_LOOK); }}>
          Voltar ao padrão
        </button>
        <button type="button" className="small" disabled={busy || sameLook(draft, saved)}
          onClick={() => { onSave(sameLook(draft, DEFAULT_TOKEN_LOOK) ? null : draft); }}>
          Salvar aparência
        </button>
      </div>
    </div>
  );
}
