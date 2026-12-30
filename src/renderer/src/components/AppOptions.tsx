import { Icon } from './Icon';
import { SidebarSection } from './SidebarSection';

interface Props {
  onOpenSheets: () => void;
  onOpenDice: () => void;
  onOpenHomebrew: () => void;
  activeHomebrewCount: number;
  onOpenCarousel: () => void;
  onOpenMeasurements: () => void;
  onOpenVtt: () => void;
}

export function AppOptions({ onOpenSheets, onOpenDice, onOpenHomebrew, activeHomebrewCount, onOpenCarousel, onOpenMeasurements, onOpenVtt }: Props) {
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
    <SidebarSection id="options-campaign" title="Campanha">
      <div className="stack">
        <button type="button" className="secondary" aria-haspopup="dialog" onClick={onOpenHomebrew}>
          <Icon name="feather-pointed" /> Regras homebrew
          {activeHomebrewCount > 0 && <span className="tag">{activeHomebrewCount}</span>}
        </button>
      </div>
    </SidebarSection>
    <SidebarSection id="options-app" title="Aplicativo">
      <div className="stack">
        <button type="button" className="secondary" aria-haspopup="dialog" onClick={onOpenCarousel}>
          <Icon name="users" /> Carrossel de combate
        </button>
        <button type="button" className="secondary" aria-haspopup="dialog" onClick={onOpenMeasurements}>
          <Icon name="ruler" /> Unidades de medida
        </button>
        <button type="button" className="secondary" aria-haspopup="dialog" onClick={onOpenVtt}>
          <Icon name="gear" /> VTT
        </button>
      </div>
    </SidebarSection>
  </div>;
}
