import { MAX_NPC_LOYALTY } from '../../../../../shared/protocol';
import { TooltipButton } from '../tooltips/TooltipButton';

interface LoyaltyProps {
  value: number | undefined;
  pending: boolean;
  onChange: (value: number | null) => void;
}

function LoyaltyStep({ value, pending, onChange, step }: LoyaltyProps & { step: -1 | 1 }) {
  const label = step === 1 ? 'Aumentar lealdade' : 'Diminuir lealdade';
  return <TooltipButton type="button" className="button button-icon-only button-borderless flexshrink decrementer"
    aria-label={label} title={label} disabled={pending || value === undefined || (step === 1 ? value >= MAX_NPC_LOYALTY : value <= 0)}
    onClick={() => { if (value !== undefined) onChange(value + step); }}>
    <i className={step === 1 ? 'fas fa-circle-plus' : 'fas fa-circle-minus'} aria-hidden="true" />
  </TooltipButton>;
}

/** Quadrone: badge beside the ability scores, with focusable +/- controls. */
export function NpcLoyaltyBadge(props: LoyaltyProps & { value: number }) {
  return <div className="ability loyalty-container flexcol" role="group" aria-label="Lealdade do PdM">
    <div className="ability-bonus-container bonus-container">
      <span className="bonus color-text-default font-data-xlarge" aria-label={'Lealdade: ' + props.value}>{props.value}</span>
      <div className="loyalty-modifier-container">
        <LoyaltyStep {...props} step={-1} />
        <LoyaltyStep {...props} step={1} />
      </div>
    </div>
    <span className="label font-label-medium color-text-gold">Lealdade</span>
  </div>;
}

/** A blank score is opt-out. All writes go through the Host's compare-and-set. */
export function NpcLoyaltyTracker(props: LoyaltyProps) {
  const { value, pending, onChange } = props;
  return <div className="npc-score-tracker list-entry npc-loyalty-tracker" role="group" aria-label="Configuração de lealdade">
    <h4 className="font-label-medium bordered"><i className="fas fa-dog color-icon-button" aria-hidden="true" /> Lealdade</h4>
    <div className="flexrow">
      <LoyaltyStep {...props} step={-1} />
      <span className="uses flexrow flexshrink">
        <input key={value ?? 'unset'} type="number" min={0} max={MAX_NPC_LOYALTY} step={1} className="value npc-loyalty-input"
          aria-label="Pontuação de lealdade" title="0–20; vazio desativa o rastreador." defaultValue={value ?? ''} placeholder="—" disabled={pending}
          onFocus={event => event.currentTarget.select()}
          onBlur={event => {
            const input = event.currentTarget;
            const next = input.value.trim() === '' && !input.validity.badInput ? null : input.valueAsNumber;
            input.value = value === undefined ? '' : String(value);
            if (next === null || (Number.isInteger(next) && next >= 0 && next <= MAX_NPC_LOYALTY)) {
              if (next !== (value ?? null)) onChange(next);
            }
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === 'Escape') {
              event.preventDefault(); event.stopPropagation();
              if (event.key === 'Escape') event.currentTarget.value = value === undefined ? '' : String(value);
              event.currentTarget.blur();
            }
          }} />
        <span className="separator color-text-lightest flexshrink">/</span>
        <span className="max color-text-default font-label-large">{MAX_NPC_LOYALTY}</span>
      </span>
      <LoyaltyStep {...props} step={1} />
    </div>
  </div>;
}
