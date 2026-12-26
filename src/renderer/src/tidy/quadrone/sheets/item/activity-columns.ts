import type { CSSProperties } from 'react';
import type { ItemColumn } from '../../components/TidyItemTable';
// Upstream activity column registry: uses/time/formulas, 5rem each,
// descending priority 500/400/300, 10rem minimum primary width.
export const ACTIVITY_COLUMNS: readonly ItemColumn[] = [
  { key: 'uses', label: 'Usos', widthRems: 5, priority: 500 },
  { key: 'time', label: 'Tempo', widthRems: 5, priority: 400 },
  { key: 'formulas', label: 'Fórmula', widthRems: 5, priority: 300 },
];
export const activityColumnStyle = (width: number): CSSProperties => ({ '--tidy-table-column-width': width + 'rem' } as CSSProperties);
