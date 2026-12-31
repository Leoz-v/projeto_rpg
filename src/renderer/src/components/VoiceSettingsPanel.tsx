import { useEffect, useRef, useState } from 'react';
import { type Microphone, openMicrophone } from '../voice/microphone';
import { microphoneError } from '../voice/voice-engine';
import { meterOf, thresholdOf } from '../voice/voice-gate';
import { keyName, setVoiceSettings, useVoiceSettings } from '../voice/voice-settings';

/** Aparelhos, modo do microfone e teste, só neste computador (nota 0398). */
export function VoiceSettingsPanel() {
  const settings = useVoiceSettings();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [capturing, setCapturing] = useState(false);

  useEffect(() => {
    const list = (): void => {
      void navigator.mediaDevices.enumerateDevices().then(setDevices, () => { setDevices([]); });
    };
    list();
    navigator.mediaDevices.addEventListener('devicechange', list);
    return () => { navigator.mediaDevices.removeEventListener('devicechange', list); };
  }, []);

  useEffect(() => {
    if (!capturing) return;
    const pick = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code && event.code !== 'Escape') setVoiceSettings({ key: event.code });
      setCapturing(false);
    };
    window.addEventListener('keydown', pick, true);
    return () => { window.removeEventListener('keydown', pick, true); };
  }, [capturing]);

  return (
    <div className="window-settings">
      <p className="hint">Estas opções afetam apenas este computador.</p>
      <fieldset className="window-settings-group">
        <legend>Aparelhos</legend>
        <DeviceSelect label="Microfone" kind="audioinput" devices={devices} value={settings.input} onChange={(input) => { setVoiceSettings({ input }); }} />
        <DeviceSelect label="Fone ou caixa de som" kind="audiooutput" devices={devices} value={settings.output} onChange={(output) => { setVoiceSettings({ output }); }} />
        <MicrophoneTest />
      </fieldset>
      <fieldset className="window-settings-group">
        <legend>Quando transmitir</legend>
        <label className="window-setting-row window-setting-select">
          <span className="window-setting-copy">
            <strong>Modo do microfone</strong>
            <span className="hint">A tecla de falar só funciona com a janela do app em foco e fora dos campos de texto.</span>
          </span>
          <select aria-label="Modo do microfone" value={settings.mode} onChange={(event) => { setVoiceSettings({ mode: event.target.value === 'push' ? 'push' : 'detect' }); }}>
            <option value="detect">Detecção de voz</option>
            <option value="push">Apertar para falar</option>
          </select>
        </label>
        {settings.mode === 'push' ? (
          <div className="window-setting-row">
            <span className="window-setting-copy"><strong>Tecla de falar</strong></span>
            <button type="button" className="secondary" aria-label={`Tecla de falar: ${keyName(settings.key)}. Trocar`} onClick={() => { setCapturing(true); }}>
              {capturing ? 'Aperte uma tecla…' : keyName(settings.key)}
            </button>
          </div>
        ) : (
          <label className="window-setting-row window-setting-select">
            <span className="window-setting-copy">
              <strong>Sensibilidade</strong>
              <span className="hint">Aumente se o começo das frases for cortado. Diminua se ruídos abrirem o microfone.</span>
            </span>
            <input type="range" min={0} max={100} step={5} value={settings.sensitivity} aria-valuetext={`${String(settings.sensitivity)}%`}
              onChange={(event) => { setVoiceSettings({ sensitivity: event.target.valueAsNumber }); }} />
          </label>
        )}
      </fieldset>
    </div>
  );
}

function DeviceSelect({ label, kind, devices, value, onChange }: {
  label: string; kind: MediaDeviceKind; devices: MediaDeviceInfo[]; value: string; onChange: (id: string) => void;
}) {
  // O sistema repete o aparelho padrão com ids próprios.
  const options = devices.filter((device) => device.kind === kind && device.deviceId !== '' && !['default', 'communications'].includes(device.deviceId));
  const missing = value !== '' && !options.some((device) => device.deviceId === value);
  return (
    <label className="window-setting-row window-setting-select">
      <span className="window-setting-copy"><strong>{label}</strong></span>
      <select aria-label={label} value={value} onChange={(event) => { onChange(event.target.value); }}>
        <option value="">Padrão do sistema</option>
        {options.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${label} ${String(index + 1)}`}</option>)}
        {missing && <option value={value}>Desconectado (usando o padrão)</option>}
      </select>
    </label>
  );
}

/** Mostra o volume, a marca da sensibilidade e devolve a própria voz no fone. */
function MicrophoneTest() {
  const { input, output, sensitivity } = useVoiceSettings();
  const [testing, setTesting] = useState(false);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const microphone = useRef<Microphone | null>(null);

  useEffect(() => {
    if (!testing) return;
    let active = true;
    const audio = new Audio();
    void openMicrophone(input, (report) => { if (active) setLevel(meterOf(report.level)); }, () => { if (active) setTesting(false); }).then((opened) => {
      if (!active) {
        opened.stop();
        return;
      }
      microphone.current = opened;
      opened.setGate('open', 0);
      audio.srcObject = new MediaStream([opened.track]);
      void audio.setSinkId(output).catch(() => undefined);
      void audio.play().catch(() => undefined);
    }, (err: unknown) => {
      if (!active) return;
      setError(microphoneError(err).replace(' Por enquanto, você só ouve.', ''));
      setTesting(false);
    });
    return () => {
      active = false;
      audio.pause();
      audio.srcObject = null;
      microphone.current?.stop();
      microphone.current = null;
      setLevel(0);
    };
  }, [testing, input, output]);

  return (
    <div className="window-setting-row window-setting-select">
      <span className="window-setting-copy">
        <strong>Testar microfone</strong>
        <span className="hint">Você ouve a própria voz. Use fones para não dar microfonia. A marca é o volume que abre a detecção de voz.</span>
        {error && <span className="error" role="alert">{error}</span>}
      </span>
      <span className="voice-test">
        <span className="voice-meter" role="meter" aria-label="Volume do microfone" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
          <span style={{ transform: `scaleX(${String(level)})` }} />
          <i style={{ left: `${String(meterOf(thresholdOf(sensitivity)) * 100)}%` }} />
        </span>
        <button type="button" className="secondary" aria-pressed={testing} onClick={() => { setError(null); setTesting(!testing); }}>{testing ? 'Parar' : 'Testar'}</button>
      </span>
    </div>
  );
}
