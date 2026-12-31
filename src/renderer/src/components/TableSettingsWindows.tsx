import { parseVoiceSettings, setVoiceSettings } from '../voice/voice-settings';
import { VoiceSettingsPanel } from './VoiceSettingsPanel';
import { useId, useRef, useState, useSyncExternalStore } from 'react';
import type { NativeDicePreferences } from '../dice/native/table-preferences';
import { DEFAULT_TARGETING_SETTINGS, type TargetingSettings } from '../canvas/targeting';
import { parseMapEffects, setMapEffects } from '../store/map-effects';
import {
  applyMeasurementPreset,
  formatLength,
  formatTravelDistance,
  formatTravelSpeed,
  formatWeight,
  getMeasurementPreset,
  resetMeasurements,
  setMeasurements,
  useMeasurements,
} from '../store/measurements';
import { AboutContent } from './About';
import { type DockPreferenceSection, defaultDockPreferences, DockPreferenceFields, useDockPreferences } from './DockPreferences';
import { MapEffectsControls } from './MapEffectsMenu';
import { SettingsWindow } from './SettingsWindow';
import { TargetHudControls } from './TargetHudControls';
import type { useWindowDisplay } from './useWindowDisplay';
import type { WindowInterfaceScale } from '../../../shared/ipc';

interface WindowProps { open: boolean; onClose: () => void }

function useReset(restore: () => void, description: string) {
  const [confirming, setConfirming] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  return {
    contentRef,
    headerActions: <button type="button" className="secondary" onClick={() => {
      contentRef.current?.scrollTo(0, 0); setConfirming(true);
    }}>Restaurar padrões</button>,
    notice: confirming && <div className="vtt-settings-notice" role="status">
      <p>{description}</p>
      <button type="button" onClick={() => { restore(); setConfirming(false); }}>Confirmar restauração</button>{' '}
      <button type="button" className="secondary" onClick={() => { setConfirming(false); }}>Cancelar</button>
    </div>,
    clear: () => { setConfirming(false); },
  };
}

const carouselSections = { layout: 'Layout', portraits: 'Retratos', resources: 'PV e recursos', information: 'Informações e controles' } as const;
const carouselIcons = { layout: 'grid', portraits: 'users', resources: 'shield-halved', information: 'list' } as const;
const carouselGroups = [
  { name: 'Aparência', items: ['layout', 'portraits', 'resources'] },
  { name: 'Interface', items: ['information'] },
] as const;

export function CarouselSettingsWindow({ open, onClose }: WindowProps) {
  const [section, setSection] = useState<DockPreferenceSection>('layout');
  const preferences = useDockPreferences();
  const { clear, ...reset } = useReset(() => { preferences.update(defaultDockPreferences); },
    'Restaurar todas as preferências locais do carrossel? As regras e a ordem do combate não serão alteradas.');
  return <SettingsWindow title="Carrossel de combate" icon="users" navigationLabel="Configurações do carrossel"
    open={open} onClose={() => { clear(); onClose(); }} sections={carouselSections} icons={carouselIcons} groups={carouselGroups}
    section={section} onSection={setSection} scope="Só para mim" {...reset}>
    {open && <div className="window-settings carousel-settings">
      <DockPreferenceFields {...preferences} section={section} />
    </div>}
  </SettingsWindow>;
}

const vttSections = { effects: 'Efeitos e som', voice: 'Voz', aim: 'Mira de tokens', indicators: 'Indicadores de alvo', display: 'Tela e janela', measurements: 'Unidades de medida', performance: 'Desempenho', about: 'Sobre' } as const;
const vttIcons = { effects: 'sparkles', voice: 'headset', aim: 'crosshairs', indicators: 'users', display: 'window-maximize', measurements: 'ruler', performance: 'gear', about: 'gear' } as const;
const vttGroups = [
  { name: 'Mapa', items: ['effects', 'aim', 'indicators'] },
  { name: 'Aplicativo', items: ['voice', 'display', 'measurements', 'performance', 'about'] },
] as const;
export type VttSection = keyof typeof vttSections;

export function VttSettingsWindow({ open, onClose, initialSection, gm, targeting, onTargetingChange, display, dice }: WindowProps & {
  initialSection?: VttSection | undefined;
  gm: boolean; targeting: TargetingSettings; onTargetingChange: (settings: TargetingSettings) => void;
  display: ReturnType<typeof useWindowDisplay>;
  dice: NativeDicePreferences;
}) {
  const [section, setSection] = useState<VttSection>(initialSection ?? 'effects');
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && initialSection !== undefined) setSection(initialSection);
  }
  const playback = useSyncExternalStore(dice.subscribePlayback, dice.getPlayback);
  const [performanceError, setPerformanceError] = useState(false);
  const descriptionId = useId();
  function changeDice(enabled: boolean) {
    try {
      dice.setPlayback({ ...dice.getPlayback(), enabled });
      setPerformanceError(false);
    } catch { setPerformanceError(true); }
  }
  const { clear, ...reset } = useReset(() => {
    setMapEffects(parseMapEffects(null, null));
    onTargetingChange({ ...DEFAULT_TARGETING_SETTINGS });
    resetMeasurements();
    setVoiceSettings(parseVoiceSettings(null));
    changeDice(true);
    void display.change({ showMenuBar: false, startupMode: 'maximized', interfaceScale: 100, rememberPlacement: true });
  }, 'Restaurar as preferências locais de efeitos, som, voz, mira, janela, unidades de medida e desempenho? O modo de tela cheia atual e a campanha não serão alterados.');
  return <SettingsWindow title="VTT" icon="gear" navigationLabel="Configurações do VTT"
    open={open} onClose={() => { clear(); onClose(); }} sections={vttSections} icons={vttIcons} groups={vttGroups}
    section={section} onSection={setSection} scope={section === 'about' ? 'Aplicativo' : 'Só para mim'} {...reset}>
    {open && section === 'effects' && <MapEffectsControls />}
    {open && (section === 'aim' || section === 'indicators') && <>
      <p className="hint">Preferências locais para os mapas 2D e 3D.</p>
      <TargetHudControls settings={targeting} isGm={gm} onChange={onTargetingChange} section={section} />
    </>}
    {open && section === 'display' && <DisplaySettings display={display} />}
    {open && section === 'voice' && <VoiceSettingsPanel />}
    {open && section === 'measurements' && <MeasurementSettingsPanel />}
    {open && section === 'performance' && <div className="window-settings">
      <p className="hint">Preferências pessoais nesta campanha.</p>
      <fieldset className="window-settings-group">
        <legend>Dados</legend>
        <label className="window-setting-row">
          <span className="window-setting-copy">
            <strong>Exibir dados 3D na mesa</strong>
            <span className="hint" id={descriptionId}>Desative para economizar recursos gráficos. A bandeja, animações e sons dos dados ficam desligados; os resultados aparecem imediatamente no chat. Os demais jogadores não são afetados.</span>
          </span>
          <input type="checkbox" aria-label="Exibir dados 3D na mesa" aria-describedby={descriptionId} checked={playback.enabled}
            onChange={event => { changeDice(event.currentTarget.checked); }} />
        </label>
      </fieldset>
      {performanceError && <p role="alert">Não foi possível salvar a preferência neste dispositivo.</p>}
    </div>}
    {open && section === 'about' && <AboutContent />}
  </SettingsWindow>;
}

function DisplaySettings({ display }: { display: ReturnType<typeof useWindowDisplay> }) {
  const { state, busy, error, change } = display;
  const id = useId();
  return <div className="window-settings">
    <p className="hint">Estas opções afetam apenas este computador.</p>
    <fieldset className="window-settings-group" disabled={!state || busy}>
      <legend>Janela</legend>
      <label className="window-setting-row window-setting-select">
        <span className="window-setting-copy">
          <strong>Ao abrir o aplicativo</strong>
          <span className="hint" id={id + '-startup'}>A escolha vale para a próxima abertura do VTT.</span>
        </span>
        <select aria-label="Modo de inicialização" aria-describedby={id + '-startup'} value={state?.startupMode ?? 'maximized'}
          onChange={event => { void change({ startupMode: event.currentTarget.value === 'normal' ? 'normal' : 'maximized' }); }}>
          <option value="maximized">Maximizada (padrão)</option>
          <option value="normal">Janela normal</option>
        </select>
      </label>
      <label className="window-setting-row">
        <span className="window-setting-copy">
          <strong>Tela cheia <kbd>F11</kbd></strong>
          <span className="hint" id={id + '-fullscreen'}>Altera a janela atual, sem mudar o modo de inicialização. Também pode alternar pelo cabeçalho.</span>
        </span>
        <input type="checkbox" aria-label="Tela cheia (F11)" aria-describedby={id + '-fullscreen'} checked={state?.fullscreen ?? false}
          onChange={event => { void change({ fullscreen: event.currentTarget.checked }); }} />
      </label>
      <label className="window-setting-row">
        <span className="window-setting-copy">
          <strong>Lembrar tamanho e posição da janela</strong>
          <span className="hint" id={id + '-placement'}>Reabre no último monitor e preserva o tamanho de janela normal. Se o monitor não estiver conectado, usa o principal.</span>
        </span>
        <input type="checkbox" aria-label="Lembrar tamanho e posição da janela" aria-describedby={id + '-placement'} checked={state?.rememberPlacement ?? true}
          onChange={event => { void change({ rememberPlacement: event.currentTarget.checked }); }} />
      </label>
    </fieldset>
    <fieldset className="window-settings-group" disabled={!state || busy}>
      <legend>Interface do aplicativo</legend>
      <label className="window-setting-row window-setting-select">
        <span className="window-setting-copy">
          <strong>Escala da interface</strong>
          <span className="hint" id={id + '-scale'}>Ajusta o tamanho dos textos, painéis e controles sem comandar o zoom do mapa.</span>
        </span>
        <select aria-label="Escala da interface" aria-describedby={id + '-scale'} value={state?.interfaceScale ?? 100}
          onChange={event => { void change({ interfaceScale: Number(event.currentTarget.value) as WindowInterfaceScale }); }}>
          {[80, 90, 100, 110, 125, 150].map(scale => <option key={scale} value={scale}>{scale}%{scale === 100 ? ' (padrão)' : ''}</option>)}
        </select>
      </label>
      <label className="window-setting-row">
        <span className="window-setting-copy">
          <strong>Mostrar barra de menu</strong>
          <span className="hint" id={id + '-menu'}>Exibe Arquivo, Editar, Exibir e Janela fora da tela cheia. Oculta por padrão; a escolha fica salva.</span>
        </span>
        <input type="checkbox" aria-label="Mostrar barra de menu" aria-describedby={id + '-menu'} checked={state?.showMenuBar ?? false}
          onChange={event => { void change({ showMenuBar: event.currentTarget.checked }); }} />
      </label>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </div>;
}

function MeasurementSettingsPanel() {
  const settings = useMeasurements();
  const preset = getMeasurementPreset(settings);
  const id = useId();
  return <div className="window-settings">
    <p className="hint">
      Preferência pessoal apenas para exibição neste computador. Não altera regras, cálculos nem os demais jogadores.
      As conversões usam valores arredondados no padrão D&amp;D (5 ft = 1,5 m · 2 lb = 1 kg · 1 mi = 1,5 km).
    </p>
    <fieldset className="window-settings-group">
      <legend>Sistema</legend>
      <label className="window-setting-row window-setting-select">
        <span className="window-setting-copy">
          <strong>Predefinição</strong>
          <span className="hint" id={id + '-preset'}>Alterna todas as unidades de uma vez ou personalize cada categoria abaixo.</span>
        </span>
        <select aria-label="Predefinição de medidas" aria-describedby={id + '-preset'} value={preset}
          onChange={event => {
            const value = event.currentTarget.value;
            if (value === 'imperial' || value === 'metric') applyMeasurementPreset(value);
          }}>
          <option value="imperial">Imperial (padrão D&amp;D)</option>
          <option value="metric">Métrico (arredondado)</option>
          {preset === 'custom' && <option value="custom" disabled>Personalizado</option>}
        </select>
      </label>
    </fieldset>
    <fieldset className="window-settings-group">
      <legend>Unidades por categoria</legend>
      <label className="window-setting-row window-setting-select">
        <span className="window-setting-copy">
          <strong>Distância e comprimento</strong>
          <span className="hint" id={id + '-length'}>Deslocamento, alcances, sentidos, elevação, luzes e régua. 1 quadrado = 5 ft ou 1,5 m.</span>
        </span>
        <select aria-label="Unidade de distância e comprimento" aria-describedby={id + '-length'} value={settings.length}
          onChange={event => { setMeasurements({ length: event.currentTarget.value === 'm' ? 'm' : 'ft' }); }}>
          <option value="ft">Pés (ft)</option>
          <option value="m">Metros (m)</option>
        </select>
      </label>
      <label className="window-setting-row window-setting-select">
        <span className="window-setting-copy">
          <strong>Peso e carga</strong>
          <span className="hint" id={id + '-weight'}>Itens, inventário, capacidade de carga e recipientes. 2 lb = 1 kg.</span>
        </span>
        <select aria-label="Unidade de peso e carga" aria-describedby={id + '-weight'} value={settings.weight}
          onChange={event => { setMeasurements({ weight: event.currentTarget.value === 'kg' ? 'kg' : 'lb' }); }}>
          <option value="lb">Libras (lb)</option>
          <option value="kg">Quilogramas (kg)</option>
        </select>
      </label>
      <label className="window-setting-row window-setting-select">
        <span className="window-setting-copy">
          <strong>Viagem e longas distâncias</strong>
          <span className="hint" id={id + '-travel'}>Jornadas, embarcações e alcances longos. 1 mi = 1,5 km.</span>
        </span>
        <select aria-label="Unidade de viagem e longas distâncias" aria-describedby={id + '-travel'} value={settings.travel}
          onChange={event => { setMeasurements({ travel: event.currentTarget.value === 'km' ? 'km' : 'mi' }); }}>
          <option value="mi">Milhas (mi / mph)</option>
          <option value="km">Quilômetros (km / km/h)</option>
        </select>
      </label>
    </fieldset>
    <fieldset className="window-settings-group">
      <legend>Prévia das conversões</legend>
      <div className="window-setting-row">
        <span className="window-setting-copy">
          <strong>1 quadrado do grid</strong>
          <span className="hint">Deslocamento padrão (6 quadrados): {formatLength(30, settings.length)}</span>
        </span>
        <strong>{formatLength(5, settings.length)}</strong>
      </div>
      <div className="window-setting-row">
        <span className="window-setting-copy">
          <strong>Carga de exemplo (FOR 10)</strong>
          <span className="hint">Item de 10 lb: {formatWeight(10, settings.weight)}</span>
        </span>
        <strong>{formatWeight(150, settings.weight)}</strong>
      </div>
      <div className="window-setting-row">
        <span className="window-setting-copy">
          <strong>Viagem diária (ritmo normal)</strong>
          <span className="hint">Velocidade por hora: {formatTravelSpeed(3, settings.travel)}</span>
        </span>
        <strong>{formatTravelDistance(24, settings.travel)}</strong>
      </div>
    </fieldset>
  </div>;
}
