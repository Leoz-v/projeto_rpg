import type { DerivedSheet } from 'rules-engine';

const pounds = (value: number): string => value.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

export function InventoryLoad({ load }: { load: DerivedSheet['inventoryLoad'] }) {
  const { capacity, weight, unknownItems, status, melded } = load;
  return <div className="stack" aria-label="Carga transportada" style={{ gap: '0.25rem' }}>
    <div className="row">
      <strong>Carga transportada</strong>
      <span className={status === 'overloaded' ? 'error' : 'hint'}>{pounds(weight)}{unknownItems > 0 ? '+' : ''} / {capacity === undefined ? '—' : pounds(capacity)} lb</span>
    </div>
    {capacity !== undefined && capacity > 0 && <progress aria-label="Capacidade de carga usada" max={capacity} value={Math.min(weight, capacity)} style={{ width: '100%' }} />}
    <span className="hint">Itens: {pounds(load.itemWeight)} lb · Moedas: {pounds(load.coinWeight)} lb
      {load.pushDragLift !== undefined && ` · Empurrar/arrastar/erguer: ${pounds(load.pushDragLift)} lb`}
    </span>
    {load.movementPenalty !== undefined && <span className="hint">Regra opcional de carga: −{load.movementPenalty} ft de deslocamento.</span>}
    {status === 'overloaded' && <span className="error">Carga acima da capacidade.</span>}
    {unknownItems > 0 && <span className="hint">{unknownItems} entrada(s) sem peso conhecido; total parcial.</span>}
    {capacity === undefined && <span className="hint">Defina o tamanho do personagem para calcular a capacidade.</span>}
    {melded && <span className="hint">Equipamento e moedas fundidos à forma; não contam como carga.</span>}
  </div>;
}
