import { useSyncExternalStore } from 'react';

/**
 * Preferências pessoais (por computador) de unidades de medida.
 * Apenas exibição/UX — não altera regras, mecânicas, rede ou valores salvos.
 *
 * Conversões arredondadas no padrão D&D 5e/2024:
 * - Comprimento: 5 ft (1 quadrado) = 1,5 m  (1 ft = 0,3 m)
 * - Peso:        2 lb = 1 kg                (1 lb = 0,5 kg)
 * - Viagem:      1 mi = 1,5 km              (1 mph = 1,5 km/h)
 */

export type LengthUnit = 'ft' | 'm';
export type WeightUnit = 'lb' | 'kg';
export type TravelUnit = 'mi' | 'km';
export type MeasurementPreset = 'imperial' | 'metric' | 'custom';

export interface MeasurementSettings {
  length: LengthUnit;
  weight: WeightUnit;
  travel: TravelUnit;
}

export const METERS_PER_FOOT = 0.3;
export const KG_PER_POUND = 0.5;
export const KM_PER_MILE = 1.5;

export const IMPERIAL_MEASUREMENTS: Readonly<MeasurementSettings> = {
  length: 'ft',
  weight: 'lb',
  travel: 'mi',
};

export const METRIC_MEASUREMENTS: Readonly<MeasurementSettings> = {
  length: 'm',
  weight: 'kg',
  travel: 'km',
};

export const DEFAULT_MEASUREMENTS: Readonly<MeasurementSettings> = IMPERIAL_MEASUREMENTS;

const KEY = 'vtt.measurements.v1';
const listeners = new Set<() => void>();

export function parseMeasurements(saved: string | null): MeasurementSettings {
  const settings: MeasurementSettings = { ...DEFAULT_MEASUREMENTS };
  if (!saved) return settings;
  try {
    const value = JSON.parse(saved) as Record<string, unknown> | null;
    if (value?.['length'] === 'ft' || value?.['length'] === 'm') settings.length = value['length'];
    if (value?.['weight'] === 'lb' || value?.['weight'] === 'kg') settings.weight = value['weight'];
    if (value?.['travel'] === 'mi' || value?.['travel'] === 'km') settings.travel = value['travel'];
  } catch {
    /* Mantém o padrão. */
  }
  return settings;
}

function read(): MeasurementSettings {
  try {
    return parseMeasurements(localStorage.getItem(KEY));
  } catch {
    return { ...DEFAULT_MEASUREMENTS };
  }
}

let current: MeasurementSettings = read();

export function getMeasurements(): MeasurementSettings {
  return current;
}

export function subscribeMeasurements(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setMeasurements(change: Partial<MeasurementSettings>): void {
  const next: MeasurementSettings = {
    length: change.length ?? current.length,
    weight: change.weight ?? current.weight,
    travel: change.travel ?? current.travel,
  };
  if (next.length === current.length && next.weight === current.weight && next.travel === current.travel) return;
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* Apenas nesta sessão. */
  }
  for (const listener of listeners) listener();
}

export function applyMeasurementPreset(preset: 'imperial' | 'metric'): void {
  setMeasurements(preset === 'metric' ? METRIC_MEASUREMENTS : IMPERIAL_MEASUREMENTS);
}

export function resetMeasurements(): void {
  setMeasurements(DEFAULT_MEASUREMENTS);
}

export function getMeasurementPreset(settings: MeasurementSettings): MeasurementPreset {
  if (settings.length === 'ft' && settings.weight === 'lb' && settings.travel === 'mi') return 'imperial';
  if (settings.length === 'm' && settings.weight === 'kg' && settings.travel === 'km') return 'metric';
  return 'custom';
}

export const useMeasurements = (): MeasurementSettings =>
  useSyncExternalStore(subscribeMeasurements, getMeasurements, getMeasurements);

const cleanZero = (n: number): number => (Object.is(n, -0) ? 0 : n);

export function feetToMeters(feet: number): number {
  return cleanZero(Math.round(feet * METERS_PER_FOOT * 10) / 10);
}

export function poundsToKilograms(pounds: number): number {
  return cleanZero(Math.round(pounds * KG_PER_POUND * 100) / 100);
}

export function milesToKilometers(miles: number): number {
  return cleanZero(Math.round(miles * KM_PER_MILE * 10) / 10);
}

export function convertLength(feet: number, unit: LengthUnit = current.length): number {
  return unit === 'm' ? feetToMeters(feet) : cleanZero(feet);
}

export function convertWeight(pounds: number, unit: WeightUnit = current.weight): number {
  return unit === 'kg' ? poundsToKilograms(pounds) : cleanZero(pounds);
}

export function convertTravelDistance(miles: number, unit: TravelUnit = current.travel): number {
  return unit === 'km' ? milesToKilometers(miles) : cleanZero(miles);
}

function formatDecimal(value: number, maxDecimals: number): string {
  const rounded = cleanZero(Math.round(value * 10 ** maxDecimals) / 10 ** maxDecimals);
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace('.', ',');
}

export function lengthUnitLabel(unit: LengthUnit = current.length): string {
  return unit === 'm' ? 'm' : 'ft';
}

export function weightUnitLabel(unit: WeightUnit = current.weight): string {
  return unit === 'kg' ? 'kg' : 'lb';
}

export function weightUnitWord(unit: WeightUnit = current.weight): string {
  return unit === 'kg' ? 'quilogramas' : 'libras';
}

export function travelUnitLabel(unit: TravelUnit = current.travel): string {
  return unit === 'km' ? 'km' : 'mi';
}

export function travelSpeedUnitLabel(unit: TravelUnit = current.travel): string {
  return unit === 'km' ? 'km/h' : 'mph';
}

/** Formata distância curta em pés ou metros (ex.: `30 ft` ou `9 m`, `5 ft` ou `1,5 m`). */
export function formatLength(feet: number, unit: LengthUnit = current.length): string {
  const value = convertLength(feet, unit);
  return `${formatDecimal(value, 1)} ${lengthUnitLabel(unit)}`;
}

/** Formata apenas o número de uma distância curta convertida (sem sufixo de unidade). */
export function formatLengthNumber(feet: number, unit: LengthUnit = current.length): string {
  return formatDecimal(convertLength(feet, unit), 1);
}

/** Formata alcance normal/longo (ex.: `20/60 ft` ou `6/18 m`). */
export function formatLengthRange(normalFeet: number, longFeet: number, unit: LengthUnit = current.length): string {
  const normal = formatDecimal(convertLength(normalFeet, unit), 1);
  const long = formatDecimal(convertLength(longFeet, unit), 1);
  return `${normal}/${long} ${lengthUnitLabel(unit)}`;
}

/** Formata apenas o número de um peso convertido em pt-BR (ex.: `1.000` ou `0,5`). */
export function formatWeightNumber(pounds: number, unit: WeightUnit = current.weight, maximumFractionDigits = 2): string {
  const value = convertWeight(pounds, unit);
  return value.toLocaleString('pt-BR', { maximumFractionDigits });
}

/** Formata peso com unidade (ex.: `10 lb` ou `5 kg`). */
export function formatWeight(pounds: number, unit: WeightUnit = current.weight, maximumFractionDigits = 2): string {
  return `${formatWeightNumber(pounds, unit, maximumFractionDigits)} ${weightUnitLabel(unit)}`;
}

/** Formata distância de viagem (ex.: `24 mi` ou `36 km`). */
export function formatTravelDistance(miles: number, unit: TravelUnit = current.travel): string {
  const value = convertTravelDistance(miles, unit);
  return `${formatDecimal(value, 1)} ${travelUnitLabel(unit)}`;
}

/** Formata velocidade de viagem/veículo (ex.: `3 mph` ou `4,5 km/h`). */
export function formatTravelSpeed(mph: number, unit: TravelUnit = current.travel): string {
  const value = convertTravelDistance(mph, unit);
  return `${formatDecimal(value, 1)} ${travelSpeedUnitLabel(unit)}`;
}

const parseRawNumber = (raw: string): number => Number(raw.replace(',', '.'));

/**
 * Converte medidas em textos de exibição (como alcances de magia `"60 ft"`, `"1 mile"`,
 * `"20/60 ft"`, `"10 lb"`) de acordo com a preferência atual do usuário.
 * Uso exclusivo para leitura/apresentação — nunca sobre entradas editáveis canônicas.
 */
export function formatMeasurementText(text: string, settings: MeasurementSettings = current): string {
  if (!text) return text;
  if (settings.length === 'ft' && settings.weight === 'lb' && settings.travel === 'mi') return text;

  let result = text;

  if (settings.length === 'm') {
    // Alcances normal/longo: "20/60 ft", "80/320 feet"
    result = result.replace(
      /\b(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)\s*(?:ft\.?|feet|foot|pés|pé)\b/gi,
      (_match, a: string, b: string) => formatLengthRange(parseRawNumber(a), parseRawNumber(b), 'm'),
    );
    // Distâncias simples: "30 ft", "60 feet", "5 foot", "15 pés"
    result = result.replace(
      /\b(\d+(?:[.,]\d+)?)\s*(?:ft\.?|feet|foot|pés|pé)(?=$|[\s,.;:)\]/])/gi,
      (_match, n: string) => formatLength(parseRawNumber(n), 'm'),
    );
  }

  if (settings.travel === 'km') {
    result = result.replace(
      /\b(\d+(?:[.,]\d+)?)\s*mph\b/gi,
      (_match, n: string) => formatTravelSpeed(parseRawNumber(n), 'km'),
    );
    result = result.replace(
      /\b(\d+(?:[.,]\d+)?)\s*(?:miles?|milhas?|mi\.?)(?=$|[\s,.;:)\]/])/gi,
      (_match, n: string) => formatTravelDistance(parseRawNumber(n), 'km'),
    );
  }

  if (settings.weight === 'kg') {
    result = result.replace(
      /\b(\d+(?:[.,]\d+)?)\s*(?:lbs?\.?|pounds?|libras?)(?=$|[\s,.;:)\]/])/gi,
      (_match, n: string) => formatWeight(parseRawNumber(n), 'kg'),
    );
  }

  return result;
}
