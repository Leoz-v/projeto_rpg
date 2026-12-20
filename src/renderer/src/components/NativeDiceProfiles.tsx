import { useState } from 'react';
import { MAX_DICE_PROFILES, MAX_PROFILE_BYTES, type NativeDiceLibrary, type NativeDiceProfile } from '../dice/native/design-library';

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

export function NativeDiceProfiles({ library }: { library: NativeDiceLibrary }) {
  const [profiles, setProfiles] = useState(() => library.profiles());
  const [name, setName] = useState('');
  const [removing, setRemoving] = useState('');
  const [message, setMessage] = useState('');
  function run(action: () => void, success: string) {
    try {
      action();
      setProfiles(library.profiles());
      setRemoving('');
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível alterar os perfis.');
    }
  }
  async function read(file: File) {
    if (file.size > MAX_PROFILE_BYTES) { setMessage('O perfil excede 1 MB.'); return; }
    try {
      const text = await file.text();
      run(() => { library.importProfile(text); }, 'Perfil importado. Use Equipar perfil para ativá-lo.');
    } catch { setMessage('Não foi possível ler o arquivo.'); }
  }
  const full = profiles.length >= MAX_DICE_PROFILES;
  return <section className="vtt-dsn-shared vtt-dice-profiles" aria-label="Perfis de aparência">
    <p className="hint">Salve uma cópia dos designs equipados em Dados personalizados. Equipar um perfil substitui a seleção atual e preserva os designs e vínculos da campanha.</p>
    <form onSubmit={event => {
      event.preventDefault();
      run(() => { library.snapshotProfile(name.trim()); setName(''); }, 'Perfil salvo neste dispositivo.');
    }}>
      <label>Nome do perfil<input value={name} maxLength={40} required onChange={event => { setName(event.currentTarget.value); }} /></label>
      <button disabled={full || !name.trim()} type="submit">Salvar seleção atual</button>
    </form>
    <h3>Meus perfis ({profiles.length}/{MAX_DICE_PROFILES})</h3>
    <ul>{profiles.map(profile => <li key={profile.name}>
      <span><strong>{profile.name}</strong><br />{profile.designs.map(die => die.dieType).join(' · ')}</span>
      <button type="button" onClick={() => { run(() => { library.applyProfile(profile.name); }, 'Perfil equipado.'); }}>Equipar perfil</button>
      <button type="button" className="secondary" onClick={() => { download(profile); }}>Exportar JSON</button>
      {removing === profile.name ? <>
        <button type="button" onClick={() => { run(() => { library.removeProfile(profile.name); }, 'Perfil removido.'); }}>Confirmar remoção</button>
        <button type="button" className="secondary" onClick={() => { setRemoving(''); }}>Cancelar</button>
      </> : <button type="button" className="secondary" onClick={() => { setRemoving(profile.name); }}>Remover</button>}
    </li>)}</ul>
    <label>Importar perfil local (JSON, até 1 MB)
      <input type="file" accept="application/json,.json" disabled={full} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void read(file);
      }} />
    </label>
    {message && <p role="status">{message}</p>}
  </section>;
}
