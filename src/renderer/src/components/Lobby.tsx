import { confirmAction } from '../store/confirm';
import { PlayerKeyApproval, PlayerKeyDetails } from './PlayerKeyRecovery';
import { Icon } from './Icon';
import { type SyntheticEvent, useEffect, useRef, useState } from 'react';
import type { AppInfo, CampaignChoice, CampaignSummary, Preferences } from '../../../shared/ipc';
import { DEFAULT_MAX_PLAYERS, DEFAULT_PORT, MAX_PLAYERS } from '../../../shared/protocol';
import { AboutButton } from './About';
import { UpdateNotice } from './UpdateNotice';
import { useReceivingTable } from '../store/loading';
import { hostTable, joinTable, leaveTable } from '../store/table';
import { LoadingNotice } from './LoadingNotice';
import ShinyText from './react-bits/ShinyText';
import { Embers } from './react-bits/Embers';
import { Tutorial } from '../tutorial/Tutorial';

/** Tela inicial: hospedar uma mesa (como mestre) ou entrar na mesa de alguém. */

const NEW_CAMPAIGN = 'new';

const optional = (value: string): string | undefined => (value.trim() === '' ? undefined : value);
const date = (at: number): string => new Date(at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });

interface FormProps {
  active: boolean;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  preferences: Preferences;
  onError: (message: string | null) => void;
}

function HostForm({ active, busy, setBusy, preferences, campaigns, onError, onCampaignsChanged }: FormProps & { campaigns: CampaignSummary[]; onCampaignsChanged: () => void }) {
  async function restore() {
    setBusy(true);
    onError(null);
    try {
      const file = await window.vtt.openRecovery();
      if (!file.ok) { onError(file.error.message); return; }
      if (!file.value) return;
      const { id, campaignName: name, details } = file.value;
      if (!(await confirmAction({ title: `Restaurar uma cópia de ${name}?`, detail: details, action: 'Criar cópia' }))) return;
      const result = await window.vtt.restoreRecovery(id);
      if (!result.ok) { onError(result.error.message); return; }
      setSelected(result.value);
      onCampaignsChanged();
    } finally { setBusy(false); }
  }

  // Com campanhas salvas, a mais recente vem selecionada: o caso comum é continuar.
  const [selected, setSelected] = useState<string>(campaigns[0]?.id ?? NEW_CAMPAIGN);
  const [campaignName, setCampaignName] = useState('');
  const [displayName, setDisplayName] = useState(preferences.displayName ?? '');
  const [port, setPort] = useState(String(preferences.lastPort ?? DEFAULT_PORT));
  const [maxPlayers, setMaxPlayers] = useState(String(preferences.lastMaxPlayers ?? DEFAULT_MAX_PLAYERS));
  const [password, setPassword] = useState('');

  /** Exclui a campanha selecionada, depois de confirmar; o arquivo vai para a Lixeira. */
  const remove = async (): Promise<void> => {
    const target = campaigns.find((c) => c.id === selected);
    if (!target) return;
    if (!(await confirmAction({ title: `Excluir a campanha "${target.name}"?`, detail: 'O arquivo vai para a Lixeira do sistema; dá para recuperá-lo de lá.', action: 'Excluir campanha', danger: true }))) return;
    setBusy(true);
    onError(null);
    const result = await window.vtt.deleteCampaign(target.id);
    setBusy(false);
    if (!result.ok) {
      onError(result.error.message);
      return;
    }
    setSelected(campaigns.find((c) => c.id !== target.id)?.id ?? NEW_CAMPAIGN);
    onCampaignsChanged();
  };

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    onError(null);
    const pass = optional(password);
    const campaign: CampaignChoice = selected === NEW_CAMPAIGN ? { kind: 'new', name: campaignName.trim() } : { kind: 'existing', id: selected };
    const error = await hostTable({ campaign, displayName: displayName.trim(), port: Number(port), maxPlayers: Number(maxPlayers), ...(pass ? { password: pass } : {}) });
    setBusy(false);
    onError(error);
  };

  return (
    <form hidden={!active} onSubmit={(e) => void submit(e)}>
      <h2>Hospedar mesa</h2>
      <button type="button" className="secondary" disabled={busy} onClick={() => void restore()}>Restaurar cópia de recuperação…</button>
      <p>Como mestre, mantenha o app aberto durante a sessão.</p>
      {campaigns.length > 0 && (
        <div className="campaign-picker">
          <label>Campanha
            <select value={selected} disabled={busy} onChange={(e) => { setSelected(e.target.value); onError(null); }}>
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name} · {date(c.lastOpenedAt)}</option>)}
              <option value={NEW_CAMPAIGN}>Nova campanha…</option>
            </select>
          </label>
          {selected === NEW_CAMPAIGN ? null : (
            <>
              <button type="button" className="secondary" disabled={busy} onClick={() => { setSelected(NEW_CAMPAIGN); onError(null); }}>
                <Icon name="plus" /> Nova
              </button>
              <button type="button" className="secondary danger" title="Excluir esta campanha" aria-label="Excluir esta campanha" onClick={() => void remove()} disabled={busy}>
                <Icon name="trash-can" />
              </button>
            </>
          )}
        </div>
      )}
      {selected !== NEW_CAMPAIGN && <PlayerKeyApproval key={selected} campaignId={selected} busy={busy} setBusy={setBusy} />}
      {selected === NEW_CAMPAIGN && (
        <label>Nome da campanha
          <input required maxLength={100} placeholder="Ex.: O vale das brumas" value={campaignName} onChange={(e) => { setCampaignName(e.target.value); }} />
        </label>
      )}
      <label>Seu nome
        <input required maxLength={100} placeholder="Nome do mestre" value={displayName} onChange={(e) => { setDisplayName(e.target.value); }} />
      </label>
      <div className="connection-fields">
        <label>Senha da mesa <small>(opcional)</small>
          <input type="password" autoComplete="new-password" maxLength={100} placeholder="Sem senha" value={password} onChange={(e) => { setPassword(e.target.value); }} />
        </label>
        <label>Porta
          <input type="number" min={1024} max={65535} value={port} onChange={(e) => { setPort(e.target.value); }} required />
        </label>
      </div>
      <div className="player-limit">
        <label>Máximo de jogadores <small>(sem contar o mestre)</small>
          <input type="number" min={1} max={MAX_PLAYERS} step={1} value={maxPlayers} aria-describedby="max-players-hint" onChange={(e) => { setMaxPlayers(e.target.value); }} required />
        </label>
        <p id="max-players-hint" role="status">{Number(maxPlayers) > DEFAULT_MAX_PLAYERS && 'Com mais jogadores, o seu computador e a sua internet trabalham mais. Os mapas podem demorar a chegar a todos.'}</p>
      </div>
      <button type="submit" disabled={busy || !displayName.trim() || (selected === NEW_CAMPAIGN && !campaignName.trim())}>
        {busy ? 'Abrindo…' : 'Hospedar mesa'} <Icon name="arrow-right" />
      </button>
    </form>
  );
}

function JoinForm({ active, busy, setBusy, preferences, onError }: FormProps) {
  const [returningPlayerId, setReturningPlayerId] = useState('');
  const [joining, setJoining] = useState(false);
  const cancelled = useRef(false);
  const receiving = useReceivingTable();
  const [address, setAddress] = useState(preferences.lastAddress ?? '');
  const [displayName, setDisplayName] = useState(preferences.displayName ?? '');
  const [password, setPassword] = useState('');

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    onError(null);
    const pass = optional(password);
    setJoining(true);
    const error = await joinTable({ address: address.trim(), ...(returningPlayerId.trim() ? { returningPlayerId: returningPlayerId.trim() } : {}), displayName: displayName.trim(), ...(pass ? { password: pass } : {}) });
    setJoining(false);
    setBusy(false);
    onError(cancelled.current ? null : error);
    cancelled.current = false;
  };

  /** Desiste da entrada; se ela acabou de dar certo, sai da mesa. */
  const cancel = async (): Promise<void> => {
    cancelled.current = true;
    const error = await leaveTable();
    if (error) onError(error);
  };

  return (
    <form hidden={!active} onSubmit={(e) => void submit(e)}>
      <h2>Entrar em mesa</h2>
      <PlayerKeyDetails value={returningPlayerId} change={setReturningPlayerId} busy={busy} />
      <p>Use o endereço que o mestre enviou para você.</p>
      <label>Endereço do Host
        <input required placeholder={`100.64.0.7:${DEFAULT_PORT} ou https://…`} value={address} onChange={(e) => { setAddress(e.target.value); }} />
      </label>
      <label>Seu nome
        <input required maxLength={100} placeholder="Nome do jogador" value={displayName} onChange={(e) => { setDisplayName(e.target.value); }} />
      </label>
      <label>Senha da mesa <small>(opcional)</small>
        <input type="password" autoComplete="off" maxLength={100} placeholder="Sem senha" value={password} onChange={(e) => { setPassword(e.target.value); }} />
      </label>
      <button type="submit" disabled={busy || !displayName.trim() || !address.trim()}>
        {busy ? 'Conectando…' : 'Entrar na mesa'} <Icon name="arrow-right" />
      </button>
      {joining && <div className="joining">
        <LoadingNotice label={receiving ? 'Recebendo a mesa…' : 'Procurando o Host…'} />
        <button type="button" className="secondary" onClick={() => void cancel()}>Cancelar</button>
      </div>}
    </form>
  );
}

function Versions() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    void window.vtt.getAppInfo().then((result) => {
      if (result.ok) setInfo(result.value);
    });
  }, []);
  if (!info) return null;
  return (
    <p className="versions hint">
      App {info.appVersion} · protocolo {info.protocolVersion} · motor de regras {info.rulesEngineVersion} · <AboutButton />
    </p>
  );
}

/** Preferências e campanhas salvas, carregadas antes dos formulários (que as usam como valor inicial). */
function useLobbyData(): { data: { preferences: Preferences; campaigns: CampaignSummary[] } | null; reloadCampaigns: () => void } {
  const [data, setData] = useState<{ preferences: Preferences; campaigns: CampaignSummary[] } | null>(null);
  useEffect(() => {
    void Promise.all([window.vtt.getPreferences(), window.vtt.listCampaigns()]).then(([prefs, list]) => {
      setData({ preferences: prefs.ok ? prefs.value : {}, campaigns: list.ok ? list.value : [] });
    });
  }, []);
  const reloadCampaigns = (): void => {
    void window.vtt.listCampaigns().then((list) => {
      if (list.ok) setData((current) => (current ? { ...current, campaigns: list.value } : current));
    });
  };
  return { data, reloadCampaigns };
}

export function Lobby({ notice }: { notice?: string | undefined }) {
  const [error, setError] = useState<string | null>(null);
  const { data, reloadCampaigns } = useLobbyData();
  const [busy, setBusy] = useState(false);
  const [host, setHost] = useState(true);
  const roleBeforeTutorial = useRef<boolean | null>(null);
  return (
    <main className="lobby">
      <div className="cover">
        <Embers />
        <h1><Icon name="dice-d20" /> VTT</h1>
        <div className="cover-caption">
          <div aria-hidden className="ornament">✦</div>
          <ShinyText
            text="Mesa virtual"
            trigger="loop"
            delay={1.2}
            color="#f4c989"
            shineColor="#fffdf0"
            shineWidth={62}
            speed={2.8}
            direction="right"
          />
          <p>Compatível com a 5ª edição · SRD 5.2.1</p>
        </div>
      </div>
      <div className="lobby-panel">
        <div className="lobby-content">
          <UpdateNotice />
          <div className="roles" role="group" aria-label="Papel na mesa">
            <button type="button" aria-pressed={host} disabled={busy} onClick={() => { setHost(true); setError(null); }}>
              <Icon name="crown" /> Mestre
            </button>
            <button type="button" aria-pressed={!host} disabled={busy} onClick={() => { setHost(false); setError(null); }}>
              <Icon name="hat-wizard" /> Jogador
            </button>
          </div>
          {notice && !error && <p className="notice" role="status">{notice}</p>}
          {data ? (
            <>
              <HostForm active={host} busy={busy} setBusy={setBusy} preferences={data.preferences} campaigns={data.campaigns} onError={setError} onCampaignsChanged={reloadCampaigns} />
              <JoinForm active={!host} busy={busy} setBusy={setBusy} preferences={data.preferences} onError={setError} />
            </>
          ) : <LoadingNotice label="Carregando campanhas…" />}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
        <Versions />
      </div>
      <Tutorial place="lobby" prepare={(needs) => {
        if (needs) {
          roleBeforeTutorial.current ??= host;
          if (needs.lobby) setHost(needs.lobby === 'host');
        } else if (roleBeforeTutorial.current !== null) {
          setHost(roleBeforeTutorial.current);
          roleBeforeTutorial.current = null;
        }
      }} />
    </main>
  );
}
