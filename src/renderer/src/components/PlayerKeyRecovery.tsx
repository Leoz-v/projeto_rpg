import { useState } from 'react';
import type { RecoveryPlayer } from '../../../shared/ipc';

export function PlayerKeyDetails({ value, change, busy }: { value: string; change: (id: string) => void; busy: boolean }) {
  const [identity, setIdentity] = useState<{ playerId: string; publicKey: string }>();
  const [error, setError] = useState('');
  async function show() {
    const result = await window.vtt.recoveryIdentity();
    if (result.ok) { setIdentity(result.value); setError(''); }
    else setError(result.error.message);
  }
  return <details>
    <summary>Recuperar acesso à mesa{value.trim() && ' · usando ID anterior'}</summary>
    <p className="hint">Envie sua chave pública ao mestre por um canal de confiança. Se trocou de aparelho, peça o ID do jogador salvo na campanha.</p>
    <button type="button" disabled={busy} onClick={() => void show()}>Mostrar minha chave pública</button>
    {error && <p role="alert">{error}</p>}
    {identity && <>
      <label>ID desta instalação<input readOnly value={identity.playerId} onFocus={e => { e.target.select(); }} /></label>
      <label>Minha chave pública<textarea readOnly rows={4} value={identity.publicKey} onFocus={e => { e.target.select(); }} /></label>
    </>}
    <label>ID anterior (opcional, só nesta entrada)
      <input disabled={busy} maxLength={36} value={value} onChange={e => { change(e.target.value); }} />
    </label>
  </details>;
}

export function PlayerKeyApproval({ campaignId, busy, setBusy }: {
  campaignId: string; busy: boolean; setBusy: (busy: boolean) => void;
}) {
  const [players, setPlayers] = useState<RecoveryPlayer[]>([]);
  const [id, setId] = useState('');
  const [key, setKey] = useState('');
  const [message, setMessage] = useState('');
  const player = players.find(p => p.id === id);
  async function load() {
    setBusy(true);
    try {
      const result = await window.vtt.recoveryPlayers(campaignId);
      setPlayers(result.ok ? result.value : []);
      setId('');
      setKey('');
      setMessage(result.ok ? result.value.length ? '' : 'Nenhum jogador nesta campanha.' : result.error.message);
    } finally { setBusy(false); }
  }
  async function approve() {
    if (!player || busy) return;
    setBusy(true);
    try {
      const result = await window.vtt.approvePlayerKey({ campaignId, playerId: id, previous: player.previous, publicKey: key.trim() });
      if (!result.ok) { setMessage(result.error.message); return; }
      if (!result.value) { setMessage('Operação cancelada.'); return; }
      setMessage('Chave autorizada. O jogador já pode usar o ID salvo ao entrar.');
      setPlayers([]);
      setKey('');
      setId('');
    } finally { setBusy(false); }
  }
  return <details>
    <summary>Recuperar acesso de um jogador</summary>
    <p className="hint">Confirme a identidade por outro canal antes de substituir a chave. A troca vale só para a campanha selecionada.</p>
    <button type="button" disabled={busy} onClick={() => void load()}>Listar jogadores</button>
    {players.length > 0 && <label>Jogador salvo
      <select disabled={busy} value={id} onChange={e => { setId(e.target.value); setKey(''); setMessage(''); }}>
        <option value="">Selecione um jogador</option>
        {players.map(p => <option key={p.id} value={p.id}>{p.displayName} · {p.id.slice(0, 8)}</option>)}
      </select>
    </label>}
    {player && <>
      <label>ID salvo para o jogador<input readOnly value={id} onFocus={e => { e.target.select(); }} /></label>
      <label>Chave pública enviada pelo jogador
        <textarea rows={4} value={key} disabled={busy} onChange={e => { setKey(e.target.value); }} />
      </label>
      <button type="button" disabled={busy || key.trim().length !== 88} onClick={() => void approve()}>
        {player.previous ? 'Revisar substituição da chave' : 'Revisar vínculo'}
      </button>
    </>}
    {message && <p role="status">{message}</p>}
  </details>;
}
