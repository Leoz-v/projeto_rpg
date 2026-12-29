import { convertWeight, weightUnitLabel } from '../../../store/measurements';
import type { TidyContainerSheetData } from '../host-api';

export type ContainerCapacity = NonNullable<TidyContainerSheetData['capacity']>;
const format = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

/** Display the Host's known lower bound, never calculate capacity from rows. */
export function capacityPresentation(capacity: ContainerCapacity) {
  const { value, max } = capacity;
  if (!(max === Infinity || (Number.isFinite(max) && max >= 0))) return undefined;
  if (value !== undefined && (!Number.isFinite(value) || value < 0)) return undefined;
  const convertLb = capacity.type === 'weight' && (capacity.units === undefined || capacity.units === 'lb');
  const units = convertLb ? weightUnitLabel() : (capacity.units ?? (capacity.type === 'weight' ? weightUnitLabel() : 'itens'));
  const displayMax = max === Infinity ? Infinity : convertLb ? convertWeight(max) : max;
  const displayValue = value === undefined ? undefined : convertLb ? convertWeight(value) : value;
  const maximum = displayMax === Infinity ? '∞' : format(displayMax);
  if (value === undefined || displayValue === undefined) {
    const current = '—';
    const usageLabel = max === Infinity ? 'Capacidade ilimitada' : 'Peso atual não informado';
    const note = 'O limite máximo é conhecido, mas a carga atual não está disponível nesta ficha.';
    return { percent: undefined, usagePercent: undefined, usageLabel, severity: 'low' as const, units, current, maximum, note, partial: true, status: undefined, empty: false,
      label: current + ' / ' + maximum + ' ' + units };
  }
  const partial = (capacity.unknownItems ?? 0) > 0;
  const rawPercent = max === Infinity || max === 0 ? undefined : Math.round(value / max * 100);
  const usagePercent = rawPercent !== undefined && Number.isFinite(rawPercent) ? rawPercent : undefined;
  const percent = max === Infinity ? undefined : max === 0 ? (value > 0 ? 100 : 0) : Math.min(100, rawPercent ?? 0);
  const severity = value > max ? 'exceeded' : percent === undefined || percent <= 100 / 3 ? 'low' : percent <= 200 / 3 ? 'medium' : 'high';
  const current = format(displayValue) + (partial ? '+' : '');
  const note = partial ? (capacity.type === 'weight' ? 'Peso parcial: há entradas sem peso conhecido.' : 'Capacidade parcial: há entradas sem quantidade conhecida.') : undefined;
  const exceeded = value > max;
  const usageLabel = usagePercent !== undefined ? (partial ? 'Uso conhecido: pelo menos ' : 'Uso: ') + format(usagePercent) + '%' :
    max === Infinity ? 'Capacidade ilimitada' : max === 0 && value === 0 ? 'Capacidade máxima zero' : max === 0 ? 'Capacidade máxima zero · acima da capacidade' : 'Uso percentual indisponível';
  const status = exceeded ? 'Acima da capacidade' : partial ? 'Total incompleto' : max === Infinity ? 'Sem limite' : undefined;
  return { percent, usagePercent, usageLabel, severity, units, current, maximum, note, partial, status, empty: value === 0 && !partial,
    label: current + ' / ' + maximum + ' ' + units };
}
