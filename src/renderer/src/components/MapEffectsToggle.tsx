import { setMapEffects, useMapEffects } from '../store/map-effects';
import { Icon } from './Icon';

/** Turns the attack and spell effects on or off, only on this computer. */
export function MapEffectsToggle() {
  const on = useMapEffects();
  return (
    <button type="button" aria-label="Efeitos no mapa" aria-pressed={on} title={on ? 'Desligar as animações de ataques e magias (só para você)' : 'Ligar as animações de ataques e magias (só para você)'} onClick={() => { setMapEffects(!on); }}>
      <Icon name="sparkles" />
    </button>
  );
}
