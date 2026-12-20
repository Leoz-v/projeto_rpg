import { useState } from 'react';
import { SHARED_DIE_FINISHES, type SharedDieFinish, type CustomDiceTerm } from '../../../shared/protocol';
import type { DieKind } from '../dice/native/geometry';
import type { NativeDiceLibrary } from '../dice/native/design-library';
import { nativeAppearance } from '../dice/native/native-appearance';
import { NativeDiceSample } from './NativeDiceSample';
import { patterns, environments, type DiceMedia } from '../dice/native/media';
import type { NativeDicePreferences } from '../dice/native/table-preferences';

const kinds: readonly DieKind[] = ['d2', 'd3', 'd4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100', 'd10ones'];

function sampleValue(kind: DieKind): number {
  return kind === 'd100' ? 90 : kind === 'd10ones' ? 0 : Number(kind.slice(1));
}

export function NativeDiceAppearancePanel({ terms, media, preferences, library }: {
  library: NativeDiceLibrary;
  terms: readonly CustomDiceTerm[]; media: DiceMedia; preferences: NativeDicePreferences;
}) {
  const [failed, setFailed] = useState(false);
  function change(update: Partial<DiceMedia>) {
    try { preferences.setMedia({ ...media, ...update }); setFailed(false); }
    catch { setFailed(true); }
  }
  const [selection, setSelection] = useState('d20');
  const [faceIndex, setFaceIndex] = useState(1);
  const [finish, setFinish] = useState<SharedDieFinish>('midnight');
  const term = terms.find(item => 'custom:' + item.denomination === selection);
  const kind = kinds.find(option => option === (term ? 'd' + String(term.values.length) : selection)) ?? 'd20';
  const value = term ? Math.min(faceIndex, term.values.length) : sampleValue(kind);
  const label = term ? String(term.values[value - 1]) : String(value);

  const [showDesign, setShowDesign] = useState(true);
  const design = library.styleFor(kind === 'd10ones' ? 'd100' : kind, term?.denomination, true);
  const active = showDesign ? design : undefined;
  const appearance = { ...nativeAppearance(active, finish), media, faces: active?.faces, ...(term ? { faceLabels: term.values.map(String) } : {}) };

  return <section className="vtt-dsn-shared" aria-label="Prévia de aparência">
    <label>Tipo de dado{' '}
      <select value={term ? selection : kind} onChange={event => {
        setSelection(event.currentTarget.value);
        setFaceIndex(1);
      }}>
        {kinds.map(option => <option key={option} value={option}>{option === 'd100' ? 'd100 (dezenas)' : option === 'd10ones' ? 'd100 (unidades)' : option}</option>)}
        {terms.map(item => <option key={item.denomination} value={'custom:' + item.denomination}>{item.label} (d{item.denomination})</option>)}
      </select>
    </label>{' '}
    {term && <label>Face da prévia{' '}
      <select value={value} onChange={event => { setFaceIndex(Number(event.currentTarget.value)); }}>
        {term.values.map((score, index) => <option key={index} value={index + 1}>{index + 1}: {score}</option>)}
      </select>
    </label>}{' '}
    {design && <label><input type="checkbox" checked={showDesign} onChange={event => {
      setShowDesign(event.currentTarget.checked);
    }} /> Mostrar design local</label>}{' '}
    <label>Acabamento da prévia{' '}
      <select disabled={Boolean(active)} value={finish} onChange={event => {
        const chosen = Object.keys(SHARED_DIE_FINISHES).find(option => option === event.currentTarget.value) as SharedDieFinish | undefined;
        if (chosen) setFinish(chosen);
      }}>
        {Object.entries(SHARED_DIE_FINISHES).map(([id, colors]) => <option key={id} value={id}>{colors.label}</option>)}
      </select>
    </label>
    <NativeDiceSample kind={kind} value={value} label={label} name={term?.label ?? kind} appearance={appearance} />
    <div className="vtt-dice-playback-fields">
      <label>Textura padrão
        <select value={media.pattern} onChange={event => { change({ pattern: event.currentTarget.value as DiceMedia['pattern'] }); }}>
          {Object.entries(patterns).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label>Iluminação
        <select value={media.environment} onChange={event => { change({ environment: event.currentTarget.value as DiceMedia['environment'] }); }}>
          {Object.entries(environments).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
    </div>
    <div className="vtt-dice-art-options">
      <label><input type="checkbox" checked={media.pips} onChange={event => {
        change({ pips: event.currentTarget.checked }); setSelection('d6');
      }} /> Pontos no d6</label>
      <label><input type="checkbox" checked={media.coin} onChange={event => {
        change({ coin: event.currentTarget.checked }); setSelection('d2');
      }} /> Moeda no d2</label>
    </div>
    <p className="hint">Essas preferências valem só para você nesta campanha. Dados personalizados mantêm seus valores e a textura do design tem prioridade.</p>
    {failed && <p role="alert">Não foi possível salvar a aparência.</p>}
  </section>;
}
