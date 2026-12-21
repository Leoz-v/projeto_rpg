import { useEffect, useRef, useState } from 'react';
import type { NativeDesignKind } from '../dice/native/design-library';
import { designSlots, faceEffects, readFaceImage, type EffectRule, type FaceArt, type FaceEffect, type FaceMark } from '../dice/native/face-art';
import { NativeEffectRules } from './NativeEffectRules';
import type { NativeDiceAppearance } from '../dice/native/preview';
import { celebrate } from '../dice/native/settlement-effects';
import { NativeDiceSample } from './NativeDiceSample';

type Props = {
  kind: NativeDesignKind;
  name: string;
  appearance: NativeDiceAppearance;
  faces: FaceArt | undefined;
  onChange: (faces: FaceArt | undefined) => void;
  setLoading: (loading: boolean) => void;
  rules: EffectRule[];
  setRules: (rules: EffectRule[]) => void;
};

export function NativeFaceEditor({ kind, name, appearance, faces, onChange, setLoading, rules, setRules }: Props) {
  const percentile = kind === 'd100';
  const count = percentile ? 10 : designSlots(kind);
  const [slot, setSlot] = useState(count - 1);
  const [error, setError] = useState('');
  const stage = useRef<HTMLDivElement>(null);
  const imagePicker = useRef<HTMLInputElement>(null);
  const clear = useRef<() => void>(() => {});
  const mark = faces?.[slot];
  const units = percentile && slot >= 10;
  const value = percentile ? (units ? slot - 10 : slot * 10) : slot + 1;
  const label = percentile && !units ? String(value).padStart(2, '0') : String(value);
  useEffect(() => () => { clear.current(); }, [slot, mark?.effect]);

  function update(next: FaceMark) {
    setError('');
    const edits = { ...faces };
    if (next.color || next.glyph || next.pixels || next.effect) {
      edits[slot] = next;
      onChange(edits);
      return;
    }
    const remaining = Object.fromEntries(Object.entries(edits).filter(([key]) => Number(key) !== slot));
    onChange(Object.keys(remaining).length ? remaining : undefined);
  }
  async function upload(file: File) {
    setLoading(true);
    try { update({ ...mark, pixels: await readFaceImage(file), glyph: undefined }); }
    catch { setError('Não foi possível abrir a imagem. Use PNG, JPEG ou WebP de até 4 MB.'); }
    finally { setLoading(false); }
  }
  function play(effect?: FaceEffect) {
    const element = stage.current;
    if (!element || !effect) return;
    clear.current();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setError('A prévia está desativada pela preferência de movimento reduzido.');
      return;
    }
    setError('');
    clear.current = celebrate(element, { x: 0.5, y: 0.5 }, effect);
  }
  function choices(title: string, offset: number) {
    return <div role="group" aria-label={title} className="vtt-face-choices">
      <strong>{title}</strong>
      {Array.from({ length: count }, (_, i) => {
        const index = i + offset;
        const text = percentile ? String(i) + (offset ? '' : '0') : String(i + 1);
        const edited = Boolean(faces?.[index]);
        return <button key={index} type="button" aria-pressed={slot === index} data-edited={edited}
          aria-label={title + ' ' + text + (edited ? ', personalizada' : '')}
          onClick={() => { setSlot(index); setError(''); }}>{text}</button>;
      })}
    </div>;
  }
  return <section className="vtt-face-editor" aria-label="Personalizar faces">
    {choices(percentile ? 'Dezenas' : 'Faces', 0)}
    {percentile && choices('Unidades', 10)}
    <div className="vtt-face-layout">
      <div className="vtt-face-stage" ref={stage}>
        <NativeDiceSample kind={units ? 'd10ones' : kind} value={value} label={label} name={name || kind}
          appearance={faces ? { ...appearance, faces } : appearance} />
      </div>
      <div className="vtt-face-fields">
        <strong>{units ? 'Unidade ' : percentile ? 'Dezena ' : 'Face '}{label}</strong>
        <label>Cor do número <input type="color" value={mark?.color ?? appearance.labelColor}
          onChange={event => { update({ ...mark, color: event.currentTarget.value }); }} /></label>
        {mark?.color && <button type="button" onClick={() => { update({ ...mark, color: undefined }); }}>Usar cor padrão</button>}
        <label>Símbolo <input type="text" value={mark?.glyph ?? ''} maxLength={12} placeholder="★"
          onChange={event => { update({ ...mark, glyph: event.currentTarget.value.trim() || undefined, pixels: undefined }); }} /></label>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" aria-label="Imagem da face"
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void upload(file);
          }} ref={imagePicker} />
        <button type="button" onClick={() => { imagePicker.current?.click(); }}>{mark?.pixels ? 'Trocar imagem' : 'Usar imagem'}</button>
        {mark?.pixels && <button type="button" onClick={() => { update({ ...mark, pixels: undefined }); }}>Remover imagem</button>}
        <label>Efeito <select value={mark?.effect ?? ''} onChange={event => {
          const effect = event.currentTarget.value as FaceEffect | '';
          update({ ...mark, effect: effect || undefined });
        }}>
          <option value="">Nenhum</option>
          {Object.entries(faceEffects).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </select></label>
        {mark?.effect && <button type="button" onClick={() => { play(mark.effect); }}>Prévia do efeito</button>}
        <button type="button" disabled={!mark} onClick={() => { update({}); }}>Restaurar face</button>
      </div>
    </div>
    {error && <p role="status">{error}</p>}
    <p className="hint">O símbolo ou a imagem acompanha o número. Os efeitos aparecem em rolagens públicas.</p>
    <NativeEffectRules sides={Number(kind.slice(1))} rules={rules} onChange={setRules} preview={play} />
  </section>;
}
