import { useRef, useState } from 'react';
import { DEFAULT_TARGETING_SETTINGS, type TargetingSettings } from '../canvas/targeting';
import { parseMapEffects, setMapEffects } from '../store/map-effects';
import { AboutContent } from './About';
import { type DockPreferenceSection, defaultDockPreferences, DockPreferenceFields, useDockPreferences } from './DockPreferences';
import { MapEffectsControls } from './MapEffectsMenu';
import { SettingsWindow } from './SettingsWindow';
import { TargetHudControls } from './TargetHudControls';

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
    {open && <>
      <p className="hint">As alterações são aplicadas imediatamente ao carrossel. Só afetam este computador.</p>
      <div className="vtt-settings-fields"><DockPreferenceFields {...preferences} section={section} /></div>
    </>}
  </SettingsWindow>;
}

const vttSections = { effects: 'Efeitos e som', aim: 'Mira de tokens', indicators: 'Indicadores de alvo', about: 'Sobre' } as const;
const vttIcons = { effects: 'sparkles', aim: 'crosshairs', indicators: 'users', about: 'gear' } as const;
const vttGroups = [
  { name: 'Mapa', items: ['effects', 'aim', 'indicators'] },
  { name: 'Aplicativo', items: ['about'] },
] as const;
type VttSection = keyof typeof vttSections;

export function VttSettingsWindow({ open, onClose, gm, targeting, onTargetingChange }: WindowProps & {
  gm: boolean; targeting: TargetingSettings; onTargetingChange: (settings: TargetingSettings) => void;
}) {
  const [section, setSection] = useState<VttSection>('effects');
  const { clear, ...reset } = useReset(() => {
    setMapEffects(parseMapEffects(null, null));
    onTargetingChange({ ...DEFAULT_TARGETING_SETTINGS });
  }, 'Restaurar as preferências locais de efeitos, som e mira? Nenhuma configuração da campanha será alterada.');
  return <SettingsWindow title="VTT" icon="gear" navigationLabel="Configurações do VTT"
    open={open} onClose={() => { clear(); onClose(); }} sections={vttSections} icons={vttIcons} groups={vttGroups}
    section={section} onSection={setSection} scope={section === 'about' ? 'Aplicativo' : 'Só para mim'} {...reset}>
    {open && section === 'effects' && <MapEffectsControls />}
    {open && (section === 'aim' || section === 'indicators') && <>
      <p className="hint">Preferências locais para os mapas 2D e 3D.</p>
      <TargetHudControls settings={targeting} isGm={gm} onChange={onTargetingChange} section={section} />
    </>}
    {open && section === 'about' && <AboutContent />}
  </SettingsWindow>;
}
