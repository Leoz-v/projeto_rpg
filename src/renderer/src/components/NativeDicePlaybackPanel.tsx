import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { defaultPlayback, type DicePlaybackSettings, type NativeDicePreferences } from '../dice/native/table-preferences';
import { defaultMedia, mediaUrl, sounds, surfaces, type DiceMedia } from '../dice/native/media';

export function NativeDicePlaybackPanel({ preferences }: { preferences: NativeDicePreferences }) {
  const settings = useSyncExternalStore(preferences.subscribePlayback, preferences.getPlayback);
  const media = useSyncExternalStore(preferences.subscribePlayback, preferences.getMedia);
  const preview = useRef<HTMLAudioElement>(null);
  const [failed, setFailed] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const silent = !settings.enabled || !settings.volume;
  useEffect(() => {
    const player = preview.current;
    if (!player) return;
    const stop = () => { player.pause(); };
    document.addEventListener('visibilitychange', stop);
    return () => {
      document.removeEventListener('visibilitychange', stop);
      stop();
    };
  }, [media.sound, media.surface, settings.volume, settings.enabled]);
  function audition(effect: boolean) {
    const player = preview.current;
    if (!player || silent || document.hidden || (effect && media.sound === 'none')) return;
    setAudioError(false);
    player.pause();
    player.volume = settings.volume / 100 * (effect ? 0.32 : 0.23);
    player.src = mediaUrl(effect ? 'effects/audio/dsn/' + media.sound + '.mp3'
      : 'audio/' + media.surface + '/surface_' + media.surface + '1.wav');
    void player.play().catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === 'AbortError')) setAudioError(true);
    });
  }
  function changeMedia(update: Partial<DiceMedia>) {
    try { preferences.setMedia({ ...media, ...update }); setFailed(false); }
    catch { setFailed(true); }
  }
  const loudness = settings.volume ? String(settings.volume) + '%' : 'Sem som';
  function change(update: Partial<DicePlaybackSettings>) {
    try {
      preferences.setPlayback({ ...settings, ...update });
      setFailed(false);
    } catch { setFailed(true); }
  }
  return <section className="vtt-dice-playback" aria-label="Movimento e som">
    <label><input type="checkbox" checked={settings.enabled}
      onChange={event => { change({ enabled: event.currentTarget.checked }); }} /> Animar rolagens em 3D</label>
    <p className="hint">Só para você nesta campanha. Com as animações desativadas ou o movimento reduzido no sistema, o resultado aparece direto no chat, sem som.</p>
    <div className="vtt-dice-playback-fields">
      <label>Força do lançamento
        <select disabled={!settings.enabled} value={settings.force}
          onChange={event => { change({ force: Number(event.currentTarget.value) as DicePlaybackSettings['force'] }); }}>
          <option value="0.5">Suave</option><option value="1">Normal</option><option value="2">Forte</option>
        </select>
      </label>
      <label>Velocidade da animação
        <select disabled={!settings.enabled} value={settings.speed}
          onChange={event => { change({ speed: Number(event.currentTarget.value) as DicePlaybackSettings['speed'] }); }}>
          <option value="1">Normal (1×)</option><option value="1.5">Rápida (1,5×)</option><option value="2">Muito rápida (2×)</option>
        </select>
      </label>
    </div>
    <label className="vtt-dice-volume">Volume das colisões e efeitos
      <input type="range" min="0" max="100" step="5" value={settings.volume} disabled={!settings.enabled}
        aria-valuetext={loudness}
        onChange={event => { change({ volume: event.currentTarget.valueAsNumber }); }} />
      <span aria-hidden="true">{loudness}</span>
    </label>
    <div className="vtt-dice-playback-fields">
      <label>Superfície sonora
        <select value={media.surface} disabled={!settings.enabled} onChange={event => { changeMedia({ surface: event.currentTarget.value as DiceMedia['surface'] }); }}>
          {Object.entries(surfaces).map(([id, title]) => <option value={id} key={id}>{title}</option>)}
        </select>
      </label>
      <label>Som da comemoração
        <select value={media.sound} disabled={!settings.enabled} onChange={event => { changeMedia({ sound: event.currentTarget.value as DiceMedia['sound'] }); }}>
          {Object.entries(sounds).map(([id, title]) => <option value={id} key={id}>{title}</option>)}
        </select>
      </label>
    </div>
    <audio ref={preview} preload="none" />
    <div className="vtt-dice-art-options">
      <button type="button" className="secondary" disabled={silent} onClick={() => { audition(false); }}>Ouvir superfície</button>
      <button type="button" className="secondary" disabled={silent || media.sound === 'none'} onClick={() => { audition(true); }}>Ouvir comemoração</button>
    </div>
    {audioError && <p role="status">Não foi possível reproduzir a prévia deste som.</p>}
    <div className="vtt-dice-art-options">
      <label><input type="checkbox" disabled={!settings.enabled} checked={media.thormund}
        onChange={event => { changeMedia({ thormund: event.currentTarget.checked }); }} /> Thormund em 3D nas comemorações</label>
    </div>
    <p className="hint">O som especial e Thormund acompanham os efeitos ativados pela mesa. Aumente o volume para ouvir os sons.</p>
    <button className="secondary" type="button" onClick={() => {
      change(defaultPlayback);
      changeMedia({ surface: defaultMedia.surface, sound: defaultMedia.sound, thormund: false });
    }}>Restaurar movimento e som</button>
    {failed && <p role="alert">Não foi possível salvar as preferências neste dispositivo.</p>}
  </section>;
}
