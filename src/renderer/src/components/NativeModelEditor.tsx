import { useRef, useState } from 'react';
import { cuts, type Cut, type DieModel } from '../dice/native/die-model';
import { downloadTemplate, importDieBody } from '../dice/native/model-file';
import type { NativeDesignKind } from '../dice/native/design-library';

export function NativeModelEditor({ kind, model, onChange, setLoading }: {
  kind: NativeDesignKind;
  model?: DieModel;
  onChange: (model?: DieModel) => void;
  setLoading: (loading: boolean) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const cut = typeof model === 'string' ? model : 'standard';
  const imported = typeof model === 'object';
  async function load(file: File) {
    setLoading(true);
    setMessage('Lendo modelo…');
    try {
      onChange(await importDieBody(kind, file));
      setMessage('Modelo carregado. Confira as faces antes de salvar.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível importar o modelo.');
    } finally { setLoading(false); }
  }
  return <div className="vtt-model-editor">
    <label>Modelo 3D <select value={imported ? 'custom' : cut} onChange={event => {
      const next = event.currentTarget.value as Cut;
      setMessage('');
      onChange(next === 'standard' ? undefined : next);
    }}>
      {Object.entries(cuts).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      {imported && <option value="custom">GLB · {model.triangles.length / 24} triângulos</option>}
    </select></label>
    <button type="button" onClick={() => {
      setMessage('');
      void downloadTemplate(kind, cut).catch(() => { setMessage('Não foi possível baixar o molde.'); });
    }}>Baixar molde {kind}</button>
    <button type="button" onClick={() => { picker.current?.click(); }}>{imported ? 'Trocar GLB' : 'Importar GLB'}</button>
    <input hidden ref={picker} type="file" accept=".glb" aria-label="Arquivo GLB do dado" onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (file) void load(file);
    }} />
    <details>
      <summary>Como editar o molde</summary>
      <p className="hint">Edite os cantos e as arestas sem mover o centro das faces. Preserve a escala e a orientação. Aplique as transformações e exporte uma única malha sem compressão, com até 2.048 triângulos e 2 MB. O dado usa as cores e os números deste editor.</p>
    </details>
    {message && <p role="status">{message}</p>}
  </div>;
}
