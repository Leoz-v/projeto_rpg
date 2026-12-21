import { useState } from 'react';
import { MAX_DICE_PROFILES, MAX_PROFILE_BYTES, NATIVE_DESIGN_KINDS, type NativeDesignKind, type NativeDiceLibrary, type NativeDiceProfile } from '../dice/native/design-library';
import { diceThemes, type DiceTheme } from '../dice/native/dice-themes';
import { nativeAppearance } from '../dice/native/native-appearance';
import type { DiceMedia } from '../dice/native/media';
import { faceEffects } from '../dice/native/face-art';
import { NativeDiceSample } from './NativeDiceSample';

function download(profile: NativeDiceProfile) {
  const blob = new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'dados-' + profile.name.replace(/[^a-zA-Z0-9_-]+/gu, '-') + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => { URL.revokeObjectURL(url); }, 1000);
}

export function NativeDiceProfiles({ library, media }: { library: NativeDiceLibrary; media: DiceMedia }) {
  const [active, setActive] = useState(() => library.theme());
  const [selection, setSelection] = useState<DiceTheme>(active ?? 'spectrum');
  const [kind, setKind] = useState<NativeDesignKind>('d20');
  const selected = diceThemes[selection];
  const value = kind === 'd100' ? 90 : Number(kind.slice(1));
  const [profiles, setProfiles] = useState(() => library.profiles());
  const [name, setName] = useState('');
  const [removing, setRemoving] = useState('');
  const [message, setMessage] = useState('');
  function run(action: () => void, success: string) {
    try {
      action();
      const theme = library.theme();
      setActive(theme);
      if (theme) setSelection(theme);
      setProfiles(library.profiles());
      setRemoving('');
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível alterar os perfis.');
    }
  }
  async function read(file: File) {
    if (file.size > MAX_PROFILE_BYTES) { setMessage('O perfil excede 2 MB.'); return; }
    try {
      const text = await file.text();
      run(() => { library.importProfile(text); }, 'Perfil importado. Use Equipar perfil para ativá-lo.');
    } catch { setMessage('Não foi possível ler o arquivo.'); }
  }
  const full = profiles.length >= MAX_DICE_PROFILES;
  return <section className="vtt-dsn-shared vtt-dice-profiles" aria-label="Perfis de aparência">
    <h3>Conjuntos temáticos</h3>
    <p className="hint">O conjunto vale para seus dados sem design equipado. Vínculos da campanha e estilos da mesa têm prioridade.</p>
    <div className="vtt-theme-display">
      <div className="vtt-theme-list" role="group" aria-label="Prévia do conjunto">
        {Object.entries(diceThemes).map(([id, theme]) => <button key={id} type="button" aria-pressed={selection === id}
          onClick={() => { setSelection(id as DiceTheme); }}>
          <i aria-hidden="true" style={{ background: theme.style.diceColor, borderColor: theme.style.edgeColor }} />
          {theme.name}{active === id && <small>Ativo</small>}
        </button>)}
      </div>
      <NativeDiceSample kind={kind} value={value} label={String(value)} name={selected.name}
        appearance={{ ...nativeAppearance(selected.style), media, finish: selected.finish }} />
    </div>
    <div className="vtt-theme-actions">
      <label>Prévia <select value={kind} onChange={event => { setKind(event.currentTarget.value as NativeDesignKind); }}>
        {NATIVE_DESIGN_KINDS.map(id => <option key={id}>{id}</option>)}
      </select></label>
      {selected.rules[0] && <span>Máximo · {faceEffects[selected.rules[0].effect]}</span>}
      <button type="button" disabled={active === selection} onClick={() => {
        run(() => { library.setTheme(selection); }, 'Conjunto equipado.');
      }}>Equipar conjunto</button>
      {active && <button type="button" className="secondary" onClick={() => {
        run(() => { library.setTheme(); }, 'Conjunto removido da seleção.');
      }}>Desequipar {diceThemes[active].name}</button>}
    </div>
    <h3>Salvar perfil</h3>
    <p className="hint">O perfil guarda o conjunto ativo e os designs equipados. Equipar um perfil substitui a seleção atual e preserva os designs e vínculos da campanha.</p>
    <form onSubmit={event => {
      event.preventDefault();
      run(() => { library.snapshotProfile(name.trim()); setName(''); }, 'Perfil salvo neste dispositivo.');
    }}>
      <label>Nome do perfil<input value={name} maxLength={40} required onChange={event => { setName(event.currentTarget.value); }} /></label>
      <button disabled={full || !name.trim()} type="submit">Salvar seleção atual</button>
    </form>
    <h3>Meus perfis ({profiles.length}/{MAX_DICE_PROFILES})</h3>
    <ul>{profiles.map(profile => <li key={profile.name}>
      <span><strong>{profile.name}</strong><br />{[profile.theme && diceThemes[profile.theme].name, ...profile.designs.map(die => die.dieType)].filter(Boolean).join(' · ')}</span>
      <button type="button" onClick={() => { run(() => { library.applyProfile(profile.name); }, 'Perfil equipado.'); }}>Equipar perfil</button>
      <button type="button" className="secondary" onClick={() => { download(profile); }}>Exportar JSON</button>
      {removing === profile.name ? <>
        <button type="button" onClick={() => { run(() => { library.removeProfile(profile.name); }, 'Perfil removido.'); }}>Confirmar remoção</button>
        <button type="button" className="secondary" onClick={() => { setRemoving(''); }}>Cancelar</button>
      </> : <button type="button" className="secondary" onClick={() => { setRemoving(profile.name); }}>Remover</button>}
    </li>)}</ul>
    <label>Importar perfil local (JSON, até 2 MB)
      <input type="file" accept="application/json,.json" disabled={full} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void read(file);
      }} />
    </label>
    {message && <p role="status">{message}</p>}
  </section>;
}
