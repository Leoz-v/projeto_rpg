import type { TargetingSettings } from '../canvas/targeting';
import { AboutButton } from './About';
import { DockPreferences, useDockPreferences } from './DockPreferences';
import { Icon } from './Icon';
import { MapEffectsControls } from './MapEffectsMenu';
import { SidebarSection } from './SidebarSection';
import { TargetHudControls } from './TargetHudControls';

interface Props {
  gm: boolean;
  targeting: TargetingSettings;
  onTargetingChange: (settings: TargetingSettings) => void;
  onOpenSheets: () => void;
  onOpenDice: () => void;
}

/** Central entry point for preferences; map and combat tools retain their quick controls. */
export function AppOptions({ gm, targeting, onTargetingChange, onOpenSheets, onOpenDice }: Props) {
  const dock = useDockPreferences();
  return <div className="app-options">
    <SidebarSection id="options-sheets-dice" title="Fichas e dados">
      <div className="stack">
        <button type="button" className="secondary" aria-haspopup="dialog" onClick={onOpenSheets}>
          <Icon name="address-book" /> Temas e regras da ficha
        </button>
        <button type="button" className="secondary" aria-haspopup="dialog" onClick={onOpenDice}>
          <Icon name="dice-d20" /> Dados 3D
        </button>
      </div>
    </SidebarSection>
    <SidebarSection id="options-map-effects" title="Efeitos no mapa" defaultOpen={false}>
      <MapEffectsControls />
    </SidebarSection>
    <SidebarSection id="options-targeting" title="Mira de tokens" defaultOpen={false}>
      <p className="hint">Preferências locais para os mapas 2D e 3D.</p>
      <TargetHudControls settings={targeting} isGm={gm} onChange={onTargetingChange} />
    </SidebarSection>
    <SidebarSection id="options-combat" title="Combate">
      <p className="hint">Aparência local, independente das regras da mesa.</p>
      <DockPreferences {...dock} />
    </SidebarSection>
    <SidebarSection id="options-app" title="Aplicativo">
      <div className="stack"><AboutButton className="secondary" /></div>
    </SidebarSection>
  </div>;
}
