import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { defaultDismissal, defaultPlayback, MAX_FADE_MS, MAX_HOLD_MS, type DiceDismissal,
  type DicePlaybackSettings, type NativeDicePreferences } from '../dice/native/table-preferences';
import { defaultMedia, mediaUrl, sounds, surfaces, type DiceMedia } from '../dice/native/media';
import { NativeThrowPreview } from './NativeThrowPreview';
import type { NativeDiceLibrary } from '../dice/native/design-library';

function TimingSlider({ label, value, max, disabled, onChange }: {
  label: string; value: number; max: number; disabled: boolean; onChange: (ms: number) => void;
}) {
  const duration = value === 0 ? 'Imediato' : (value / 1000).toLocaleString('pt-BR') + ' s';
  return <label className="vtt-dice-timing">
    <span>{label}</span>
    <input type="range" min={0} max={max} step={100} value={value} disabled={disabled}
      aria-label={label} aria-valuetext={duration} onChange={event => { onChange(event.currentTarget.valueAsNumber); }} />
    <span aria-hidden="true">{duration}</span>
  </label>;
}

export function NativeDicePlaybackPanel({ preferences, library }: { preferences: NativeDicePreferences; library: NativeDiceLibrary }) {
  const settings = useSyncExternalStore(preferences.subscribePlayback, preferences.getPlayback);
  const media = useSyncExternalStore(preferences.subscribePlayback, preferences.getMedia);
  const preview = useRef<HTMLAudioElement>(null);
  const [failed, setFailed] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const silent = !settings.enabled || !settings.volume;
  const effectVolume = settings.effectVolume ?? 100;
  const celebrations = settings.celebrations ?? true;
  const dismissal = settings.dismissal ?? defaultDismissal;
  useEffect(() => {
    const player = preview.current;
    if (!player) return;
    const stop = () => { player.pause(); };
    document.addEventListener('visibilitychange', stop);
    return () => {
      document.removeEventListener('visibilitychange', stop);
      stop();
    };
  }, [media.sound, media.surface, settings.volume, settings.enabled, effectVolume, celebrations]);
  function audition(effect: boolean) {
    const player = preview.current;
    if (!player || silent || document.hidden || (effect && media.sound === 'none')) return;
    setAudioError(false);
    player.pause();
    player.volume = settings.volume / 100 * (effect ? 0.32 * effectVolume / 100 : 0.23);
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
  function changeDismissal(update: Partial<DiceDismissal>) {
    change({ dismissal: { ...dismissal, ...update } });
  }
  return <section className="vtt-dice-playback" aria-label="Movimento e som">
    <label><input type="checkbox" checked={settings.enabled}
      onChange={event => { change({ enabled: event.currentTarget.checked }); }} /> Animar rolagens em 3D</label>
    <p className="hint">Só para você nesta campanha. Desativar também desliga a bandeja 3D; o resultado aparece direto no chat, sem som. A mesma opção fica em VTT → Desempenho. Com movimento reduzido no sistema, as rolagens também aparecem direto no chat.</p>
    <fieldset className="vtt-dice-group"><legend>Lançamento</legend>
    <div className="vtt-dice-playback-fields">
      <label>Estilo de lançamento
        <select disabled={!settings.enabled} value={settings.throwStyle ?? 'scatter'}
          onChange={event => { change({ throwStyle: event.currentTarget.value as DicePlaybackSettings['throwStyle'] }); }}>
          <option value="scatter">Dispersão central</option>
          <option value="roll">Rolagem lateral</option>
          <option value="arc">Arco alto</option>
          <option value="drop">Queda vertical</option>
        </select>
      </label>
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
    <p className="hint">Lançamentos com mira seguem o gesto original. A prévia usa três dados de exemplo e não envia nada ao chat.</p>
    {settings.enabled && <NativeThrowPreview settings={settings} media={media} library={library} />}
    </fieldset>
    <fieldset className="vtt-dice-group" disabled={!settings.enabled}><legend>Som e efeitos</legend>
    <label className="vtt-dice-volume">Volume das colisões e efeitos
      <input type="range" min="0" max="100" step="5" value={settings.volume} disabled={!settings.enabled}
        aria-valuetext={loudness}
        onChange={event => { change({ volume: event.currentTarget.valueAsNumber }); }} />
      <span aria-hidden="true">{loudness}</span>
    </label>
    <label><input type="checkbox" checked={celebrations} onChange={event => { change({ celebrations: event.currentTarget.checked }); }} /> Mostrar comemorações</label>
    <label className="vtt-dice-volume">Volume relativo das comemorações
      <input type="range" min="0" max="100" step="5" value={effectVolume} disabled={!celebrations || silent}
        aria-valuetext={String(effectVolume) + '%'} onChange={event => { change({ effectVolume: event.currentTarget.valueAsNumber }); }} />
      <span aria-hidden="true">{effectVolume}%</span>
    </label>
    <div className="vtt-dice-playback-fields">
      <label>Superfície sonora
        <select value={media.surface} disabled={!settings.enabled} onChange={event => { changeMedia({ surface: event.currentTarget.value as DiceMedia['surface'] }); }}>
          {Object.entries(surfaces).map(([id, title]) => <option value={id} key={id}>{title}</option>)}
        </select>
      </label>
      <label>Som da comemoração
        <select value={media.sound} disabled={!celebrations} onChange={event => { changeMedia({ sound: event.currentTarget.value as DiceMedia['sound'] }); }}>
          {Object.entries(sounds).map(([id, title]) => <option value={id} key={id}>{title}</option>)}
        </select>
      </label>
    </div>
    <audio ref={preview} preload="none" />
    <div className="vtt-dice-art-options">
      <button type="button" className="secondary" disabled={silent} onClick={() => { audition(false); }}>Ouvir superfície</button>
      <button type="button" className="secondary" disabled={silent || !celebrations || !effectVolume || media.sound === 'none'} onClick={() => { audition(true); }}>Ouvir comemoração</button>
    </div>
    {audioError && <p role="status">Não foi possível reproduzir a prévia deste som.</p>}
    <div className="vtt-dice-art-options">
      <label><input type="checkbox" disabled={!celebrations} checked={media.thormund}
        onChange={event => { changeMedia({ thormund: event.currentTarget.checked }); }} /> Thormund em 3D nas comemorações</label>
    </div>
    <p className="hint">O som especial e Thormund acompanham os efeitos ativados pela mesa. Aumente o volume para ouvir os sons.</p>
    </fieldset>

    <fieldset className="vtt-dice-dismissal" disabled={!settings.enabled}>
      <legend>Após a rolagem</legend>
      <label><input type="checkbox" checked={dismissal.autoHide}
        onChange={event => { changeDismissal({ autoHide: event.currentTarget.checked }); }} /> Ocultar automaticamente</label>
      {dismissal.autoHide ? <>
        <TimingSlider label="Tempo na mesa" value={dismissal.holdMs} max={MAX_HOLD_MS} disabled={!settings.enabled}
          onChange={holdMs => { changeDismissal({ holdMs }); }} />
        <TimingSlider label="Minhas rolagens livres" value={dismissal.pickupMs} max={MAX_HOLD_MS} disabled={!settings.enabled}
          onChange={pickupMs => { changeDismissal({ pickupMs }); }} />
        <p className="hint">Segure ou selecione um dado da sua rolagem livre para mantê-lo na mesa.</p>
      </> : <p className="hint">Os dados ficam visíveis até você dispensá-los ou começar outra rolagem.</p>}
      <TimingSlider label="Desaparecimento gradual" value={dismissal.fadeMs} max={MAX_FADE_MS} disabled={!settings.enabled}
        onChange={fadeMs => { changeDismissal({ fadeMs }); }} />
      <label><input type="checkbox" checked={dismissal.clickToDismiss}
        onChange={event => { changeDismissal({ clickToDismiss: event.currentTarget.checked }); }} /> Dispensar ao clicar no mapa</label>
      <p className="hint">O tempo começa quando os dados param. O resultado aparece no chat sem esperar pelo desaparecimento.</p>
    </fieldset>
    <button className="secondary" type="button" onClick={() => {
      try {
        const { size, placement, layer, area } = settings;
        preferences.setPlayback({ ...defaultPlayback, size: size ?? defaultPlayback.size, placement, layer, area });
        preferences.setMedia({ ...media, surface: defaultMedia.surface, sound: defaultMedia.sound, thormund: false });
        setFailed(false);
      } catch { setFailed(true); }
    }}>Restaurar movimento e som</button>
    {failed && <p role="alert">Não foi possível salvar as preferências neste dispositivo.</p>}
  </section>;
}
