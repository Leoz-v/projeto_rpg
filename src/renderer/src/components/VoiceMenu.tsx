import { useEffect, useId, useRef, useState } from 'react';
import type { TableView } from '../../../shared/ipc';
import type { VoiceMember } from '../../../shared/protocol';
import { useVoice, useVoiceSession, voice } from '../voice/voice-store';
import { getVoiceSettings, keyName, setVoiceSettings, useVoiceSettings } from '../voice/voice-settings';
import { Icon } from './Icon';

/** Voz da mesa no cabeçalho: entrar, mudo e quem está falando (nota 0398). */
export function VoiceMenu({ view, onOpenSettings }: { view: TableView; onOpenSettings: () => void }) {
  const { playerId, role } = view.info;
  useVoiceSession(playerId);
  const state = useVoice();
  const settings = useVoiceSettings();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    return () => { document.removeEventListener('pointerdown', outside, true); };
  }, [open]);

  if (!state) return null;
  const { roster, status, muted, speaking } = state;
  const inside = status === 'in';
  const name = (id: string): string => view.state.players[id]?.displayName ?? 'Alguém';
  const self = roster.members.find((member) => member.playerId === playerId);
  const reserved = roster.privateWith;
  const others = (reserved ?? []).filter((id) => id !== playerId);
  const muteLabel = muted ? 'Ativar microfone' : 'Silenciar microfone';

  return (
    <div ref={root} className="voice-menu" onKeyDown={(event) => {
      if (event.key !== 'Escape' || !open) return;
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    }}>
      <button ref={button} type="button" title="Voz da mesa"
        aria-label={roster.members.length > 0 ? `Voz, ${String(roster.members.length)} na sala` : 'Voz'} aria-expanded={open} aria-controls={panel} data-active={inside}
        data-private={reserved !== null} onClick={() => { setOpen(!open); }}>
        <Icon name="headset" /> <span className="voice-name">Voz</span>
        {roster.members.length > 0 && <span className="tag" aria-hidden>{roster.members.length}</span>}
      </button>
      {inside && (
        <button type="button" className="voice-mute" aria-label={muteLabel} title={muteLabel} aria-pressed={muted}
          data-speaking={speaking.has(playerId)} onClick={() => { voice.setMuted(!muted); }}>
          <Icon name={muted ? 'microphone-off' : 'microphone'} />
        </button>
      )}
      {open && (
        <div id={panel} role="group" aria-label="Voz da mesa" className="voice-panel">
          {reserved && (
            <div className="voice-private" role="status">
              <span>Conversa reservada: {others.map(name).join(', ')}. Os outros não ouvem.</span>
              {role === 'gm' && <button type="button" className="secondary small" onClick={() => { voice.talkPrivately([]); }}>Encerrar</button>}
            </div>
          )}
          {self?.silenced && <p className="hint" role="status">O mestre silenciou você. Ninguém ouve seu microfone.</p>}
          {state.error && <p className="error" role="alert">{state.error}</p>}
          {roster.members.length === 0
            ? <p className="hint">Ninguém está na voz ainda.</p>
            : (
              <ul>
                {roster.members.map((member) => (
                  <Member key={member.playerId} member={member} name={name(member.playerId)} self={member.playerId === playerId}
                    speaking={speaking.has(member.playerId)} connection={state.links[member.playerId]} inside={inside}
                    volume={settings.volumes[member.playerId] ?? 100} gm={role === 'gm'} reserved={others} />
                ))}
              </ul>
            )}
          {inside ? (
            <>
              <label className="voice-mode">Microfone
                <select value={settings.mode} onChange={(event) => { setVoiceSettings({ mode: event.target.value === 'push' ? 'push' : 'detect' }); }}>
                  <option value="detect">Detecção de voz</option>
                  <option value="push">Apertar para falar ({keyName(settings.key)})</option>
                </select>
              </label>
              <div className="voice-actions">
                <button type="button" className="secondary small" onClick={onOpenSettings}>Ajustes de voz</button>
                <button type="button" className="secondary small danger" onClick={voice.leave}>Sair da voz</button>
              </div>
            </>
          ) : (
            <>
              <button type="button" disabled={status === 'joining'} onClick={voice.join}>{status === 'joining' ? 'Entrando…' : 'Entrar na voz'}</button>
              <div className="voice-actions"><button type="button" className="secondary small" onClick={onOpenSettings}>Ajustes de voz</button></div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Member({ member, name, self, speaking, connection, inside, volume, gm, reserved }: {
  member: VoiceMember; name: string; self: boolean; speaking: boolean; connection: string | undefined; inside: boolean;
  volume: number; gm: boolean; reserved: string[];
}) {
  const { playerId } = member;
  const chosen = reserved.includes(playerId);
  const note = member.silenced ? 'silenciado pelo mestre' : member.muted ? 'mudo'
    : self || !inside || connection !== 'connecting' ? speaking ? 'falando' : '' : 'conectando…';
  return (
    <li data-speaking={speaking}>
      <div className="voice-member">
        <span className="dot" aria-hidden />
        <strong>{name}</strong>
        {self && <span className="tag">você</span>}
        {connection === 'relayed' && <span className="tag" title="Não há caminho direto entre vocês. O som passa pelo computador do mestre, com um pouco mais de atraso.">pela mesa</span>}
        {note && <span className="hint">{note}</span>}
      </div>
      {!self && inside && (
        <div className="voice-controls">
          <input type="range" min={0} max={100} step={5} value={volume} aria-label={`Volume de ${name}`} aria-valuetext={`${String(volume)}%`}
            onChange={(event) => {
              const { valueAsNumber } = event.target;
              setVoiceSettings({ volumes: { ...getVoiceSettings().volumes, [playerId]: valueAsNumber } });
            }} />
          {gm && (
            <>
              <button type="button" className="secondary small" aria-pressed={member.silenced} aria-label={`Silenciar ${name} para todos`}
                onClick={() => { voice.silence(playerId, !member.silenced); }}>
                {member.silenced ? 'Liberar' : 'Silenciar'}
              </button>
              <button type="button" className="secondary small" aria-pressed={chosen} aria-label={`Conversa reservada com ${name}`}
                onClick={() => { voice.talkPrivately(chosen ? reserved.filter((id) => id !== playerId) : [...reserved, playerId]); }}>
                Reservar
              </button>
            </>
          )}
        </div>
      )}
    </li>
  );
}
