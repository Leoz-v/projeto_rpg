import { formatLength, formatWeightNumber, useMeasurements, weightUnitLabel, weightUnitWord } from '../../../store/measurements';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { WeightDistributionTooltip } from '../tooltips/QuadroneTooltips';
import { inventoryWeightSummary } from '../tooltips/inventory-reference';
import type { InventoryLoad } from '../host-api';

export const formatWeight = (value: number): string => formatWeightNumber(value);

/** Read the host's calculated values; older hosts do not provide a load. */
export function EncumbranceBar({ load }: { load: InventoryLoad }) {
  const { weight: weightUnit, length: lengthUnit } = useMeasurements();
  const unit = weightUnitLabel(weightUnit);
  const { capacity, weight, unknownItems, status } = load;
  const ratio = capacity !== undefined && capacity > 0 ? Math.min(100, weight / capacity * 100) : undefined;
  return (
    <section className="tidy5e-embedded-panel flexcol" aria-label="Carga transportada" style={{ gap: '0.35rem' }}>
      <div className="flexrow" style={{ justifyContent: 'space-between', gap: '0.5rem' }}>
        <strong className="font-label-medium">Carga transportada</strong>
        <span className={status === 'overloaded' ? 'font-data-medium color-text-warning' : 'font-data-medium'}>
          {formatWeight(weight)}{unknownItems > 0 ? '+' : ''} / {capacity === undefined ? '—' : formatWeight(capacity)} {unit}
        </span>
      </div>
      {ratio !== undefined && (
        <TidyTooltip content={<WeightDistributionTooltip {...inventoryWeightSummary(load)} />} renderTrigger={trigger => <div {...trigger} tabIndex={0} data-tooltip-direction="UP" role="meter" aria-label={unknownItems > 0 ? 'Carga conhecida' : 'Capacidade de carga usada'}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={ratio}
          aria-valuetext={`${formatWeight(weight)} ${weightUnitWord(weightUnit)} de ${formatWeight(capacity ?? 0)}${unknownItems ? ', total parcial' : ''}`}
          style={{ background: 'rgba(128,128,128,0.2)', height: '0.65rem', borderRadius: '0.3rem', overflow: 'hidden' }}>
          <div style={{ width: `${ratio}%`, height: '100%', background: status === 'overloaded' ? '#b54c40' : 'var(--t5e-primary-accent-color, #77946b)' }} />
        </div>} />
      )}
      <span className="font-default-small color-text-lighter">
        Itens: {formatWeight(load.itemWeight)} {unit} · Moedas: {formatWeight(load.coinWeight)} {unit}
        {load.pushDragLift !== undefined && ` · Empurrar/arrastar/erguer: ${formatWeight(load.pushDragLift)} ${unit}`}
      </span>
      {load.movementPenalty !== undefined && <span className="font-default-small color-text-lighter">Regra opcional de carga: −{formatLength(load.movementPenalty, lengthUnit)} de deslocamento.</span>}
      {status === 'overloaded' && <span role="status" className="font-label-medium color-text-warning">Carga acima da capacidade.</span>}
      {unknownItems > 0 && <span className="font-default-small color-text-lighter">{unknownItems} entrada(s) sem peso conhecido; total parcial.</span>}
      {capacity === undefined && <span className="font-default-small color-text-lighter">Tamanho do personagem não definido.</span>}
      {load.melded && <span className="font-default-small color-text-lighter">Equipamento e moedas fundidos à forma; não contam como carga.</span>}
    </section>
  );
}
