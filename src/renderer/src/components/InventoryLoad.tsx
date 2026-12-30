import type { DerivedSheet } from 'rules-engine';
import { formatLength, formatWeightNumber, useMeasurements, weightUnitLabel } from '../store/measurements';

export function InventoryLoad({ load }: { load: DerivedSheet['inventoryLoad'] }) {
  const { weight: weightUnit, length: lengthUnit } = useMeasurements();
  const unit = weightUnitLabel(weightUnit);
  const pounds = (value: number): string => formatWeightNumber(value, weightUnit, 3);
  const { capacity, weight, unknownItems, status, melded } = load;
  return <div className="stack" aria-label="Carga transportada" style={{ gap: '0.25rem' }}>
    <div className="row">
      <strong>Carga transportada</strong>
      <span className={status === 'overloaded' ? 'error' : 'hint'}>{pounds(weight)}{unknownItems > 0 ? '+' : ''} / {capacity === undefined ? '—' : pounds(capacity)} {unit}</span>
    </div>
    {capacity !== undefined && capacity > 0 && <progress aria-label="Capacidade de carga usada" max={capacity} value={Math.min(weight, capacity)} style={{ width: '100%' }} />}
    <span className="hint">Itens: {pounds(load.itemWeight)} {unit} · Moedas: {pounds(load.coinWeight)} {unit}
      {load.pushDragLift !== undefined && ` · Empurrar/arrastar/erguer: ${pounds(load.pushDragLift)} ${unit}`}
    </span>
    {load.movementPenalty !== undefined && <span className="hint">Regra opcional de carga: −{formatLength(load.movementPenalty, lengthUnit)} de deslocamento.</span>}
    {status === 'overloaded' && <span className="error">Carga acima da capacidade.</span>}
    {unknownItems > 0 && <span className="hint">{unknownItems} entrada(s) sem peso conhecido; total parcial.</span>}
    {capacity === undefined && <span className="hint">Defina o tamanho do personagem para calcular a capacidade.</span>}
    {melded && <span className="hint">Equipamento e moedas fundidos à forma; não contam como carga.</span>}
  </div>;
}
