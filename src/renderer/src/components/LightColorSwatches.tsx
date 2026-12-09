import { LIGHT_COLOR_SWATCHES } from './lighting-hud-helpers';

interface Props {
  color: string;
  onChange: (color: string) => void;
  disabled?: boolean;
}

/** Paleta compartilhada entre a criação de luz e a HUD contextual. */
export function LightColorSwatches({ color, onChange, disabled = false }: Props) {
  return (
    <div className="fog-popover-row light-color-swatches" role="group" aria-label="Cores predefinidas">
      {LIGHT_COLOR_SWATCHES.map((swatch) => {
        const active = color.toLowerCase() === swatch.hex;
        return (
          <button
            key={swatch.hex}
            type="button"
            title={`${swatch.label} (${swatch.hex})`}
            className={active ? 'active' : ''}
            aria-pressed={active}
            disabled={disabled}
            onClick={() => { onChange(swatch.hex); }}
          >
            <span aria-hidden="true" style={{ background: swatch.hex }} />
            {swatch.label}
          </button>
        );
      })}
    </div>
  );
}
