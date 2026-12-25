import type { TidySpellPresentation } from '../host-api';

type Supply = NonNullable<TidySpellPresentation['materialSupplies']>[number];
export function materialSupplyText(row: Supply): string {
  return row.label + ': ' + String(row.available) + '/' + String(row.quantity) + (row.costGp > 0 ? ' · ' + String(row.costGp) + ' PO' : '') +
    (row.consumed ? ' · Consumido' : ' · Reutilizável');
}

/** Shared dependency summary for embedded descriptions and casting dialogs.
 * Counts are a presentation from the Host; no inventory decisions happen here. */
export function SpellMaterialSupplies({ rows, problem }: { rows: readonly Supply[]; problem?: string | undefined }) {
  if (!rows.length && !problem) return null;
  return <section className="stack" aria-label="Suprimentos materiais">
    {rows.map((row, index) => <span key={row.itemId + ':' + String(index)} className={row.available < row.quantity ? 'font-data-medium color-text-warning' : 'font-data-medium'}>
      <i className="fas fa-gem" aria-hidden="true" /> {materialSupplyText(row)}
    </span>)}
    {problem && <p className="error" role="alert">{problem}</p>}
  </section>;
}
