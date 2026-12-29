import { formatLength, useMeasurements, weightUnitLabel } from '../../../store/measurements';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { TooltipButton } from '../tooltips/TooltipButton';
import { WeightDistributionTooltip } from '../tooltips/QuadroneTooltips';
import { inventoryWeightSummary } from '../tooltips/inventory-reference';
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import type { InventoryLoad } from '../host-api';
import { EncumbranceBar, formatWeight } from './EncumbranceBar';

export function CompactInventoryLoad({ load, strength, size }: {
  load: InventoryLoad;
  strength?: number;
  size?: string | null;
}) {
  const { weight: weightUnit, length: lengthUnit } = useMeasurements();
  const { capacity, weight, unknownItems, movementPenalty, melded, status } = load;
  const knownCapacity = capacity !== undefined && capacity > 0;
  const percentage = knownCapacity ? Math.min(100, weight / capacity * 100) : 0;
  const total = `${formatWeight(weight)}${unknownItems > 0 ? '+' : ''} / ${capacity === undefined ? '—' : formatWeight(capacity)} ${weightUnitLabel(weightUnit)}`;
  const notices = [
    status === 'overloaded' ? 'Carga acima da capacidade' : '',
    unknownItems ? 'Peso parcial' : '',
    movementPenalty ? '−' + formatLength(movementPenalty, lengthUnit) : '',
    melded ? 'Carga fundida' : '',
  ].filter(Boolean);
  return <div className="inventory-load-summary">
    {strength !== undefined && <span className="pill"><span>Força</span> <strong>{strength}</strong></span>}
    {size && <span className="pill"><span>Tamanho</span> <strong>{size}</strong></span>}
    <TidyTooltip content={<WeightDistributionTooltip {...inventoryWeightSummary(load)} />} renderTrigger={trigger => <div {...trigger} className={`meter progress encumbrance theme-dark${weight === 0 ? ' empty' : ''}${status === 'overloaded' ? ' exceeded' : ''}`}
      role={knownCapacity ? 'meter' : undefined} aria-label="Carga transportada"
      aria-valuemin={knownCapacity ? 0 : undefined} aria-valuemax={knownCapacity ? 100 : undefined}
      aria-valuenow={knownCapacity ? percentage : undefined}
      aria-valuetext={knownCapacity ? total + (notices.length ? ' · ' + notices.join(' · ') : '') : undefined}
      data-tooltip-direction="UP" tabIndex={0}
      style={{ '--bar-percentage': `${percentage}%` } as CSSProperties}>
      <div className="label">
        <i className="fas fa-weight-hanging text-label-icon" aria-hidden="true" />
        <span>{total}</span>
      </div>
    </div>} />
    {notices.length > 0 && <span className="inventory-load-notices">{notices.join(' · ')}</span>}
  </div>;
}

/** Local disclosure only: detailed load and Host operations stay available
 * without pushing the item tables down on every visit. */
export function InventoryWorkspace({ load, strength, size, pinControl, management, suppressManagement = false }: {
  load?: InventoryLoad;
  strength?: number;
  size?: string | null;
  pinControl?: ReactNode;
  management?: () => ReactNode;
  suppressManagement?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const hasDetails = !!load || !!management;
  const open = expanded && !suppressManagement;
  return <>
    <div className="inventory-workspace">
      {load && <CompactInventoryLoad load={load} strength={strength} size={size} />}
      <div className="inventory-workspace-actions">
        {pinControl}
        {hasDetails && <TooltipButton type="button" className="button button-secondary button-small" disabled={suppressManagement}
          aria-expanded={open} aria-controls={id} aria-label="Carga e recipientes" title="Ver detalhes de carga e gerenciar recipientes"
          onClick={() => setExpanded(value => !value)}>
          <i className="fas fa-box-archive" aria-hidden="true" />
          <span>Gerenciar</span>
        </TooltipButton>}
      </div>
    </div>
    {hasDetails && <div className="inventory-workspace-details" id={id} hidden={!open}>
      {!suppressManagement && <>
        {load && <EncumbranceBar load={load} />}
        {management?.()}
      </>}
    </div>}
  </>;
}
