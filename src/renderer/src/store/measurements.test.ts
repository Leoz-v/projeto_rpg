import { afterEach, describe, expect, it } from 'vitest';
import {
  applyMeasurementPreset,
  feetToMeters,
  formatLength,
  formatLengthRange,
  formatMeasurementText,
  formatTravelDistance,
  formatTravelSpeed,
  formatWeight,
  formatWeightNumber,
  getMeasurementPreset,
  getMeasurements,
  IMPERIAL_MEASUREMENTS,
  METRIC_MEASUREMENTS,
  milesToKilometers,
  parseMeasurements,
  poundsToKilograms,
  resetMeasurements,
  setMeasurements,
} from './measurements';

afterEach(() => {
  resetMeasurements();
});

describe('measurements store & conversions', () => {
  it('converts feet to meters using rounded D&D 5e ratio (5 ft = 1.5 m)', () => {
    expect(feetToMeters(0)).toBe(0);
    expect(feetToMeters(5)).toBe(1.5);
    expect(feetToMeters(10)).toBe(3);
    expect(feetToMeters(15)).toBe(4.5);
    expect(feetToMeters(30)).toBe(9);
    expect(feetToMeters(60)).toBe(18);
    expect(feetToMeters(120)).toBe(36);
    expect(feetToMeters(-5)).toBe(-1.5);
  });

  it('converts pounds to kilograms using rounded D&D ratio (2 lb = 1 kg)', () => {
    expect(poundsToKilograms(0)).toBe(0);
    expect(poundsToKilograms(1)).toBe(0.5);
    expect(poundsToKilograms(2)).toBe(1);
    expect(poundsToKilograms(10)).toBe(5);
    expect(poundsToKilograms(150)).toBe(75);
    expect(poundsToKilograms(0.5)).toBe(0.25);
  });

  it('converts miles to kilometers using rounded D&D ratio (1 mi = 1.5 km)', () => {
    expect(milesToKilometers(0)).toBe(0);
    expect(milesToKilometers(1)).toBe(1.5);
    expect(milesToKilometers(2)).toBe(3);
    expect(milesToKilometers(3)).toBe(4.5);
    expect(milesToKilometers(24)).toBe(36);
    expect(milesToKilometers(30)).toBe(45);
  });

  it('formats lengths, ranges, weights and travel units in pt-BR', () => {
    expect(formatLength(5, 'ft')).toBe('5 ft');
    expect(formatLength(5, 'm')).toBe('1,5 m');
    expect(formatLength(30, 'm')).toBe('9 m');

    expect(formatLengthRange(20, 60, 'ft')).toBe('20/60 ft');
    expect(formatLengthRange(20, 60, 'm')).toBe('6/18 m');

    expect(formatWeight(10, 'lb')).toBe('10 lb');
    expect(formatWeight(10, 'kg')).toBe('5 kg');
    expect(formatWeight(1, 'kg')).toBe('0,5 kg');
    expect(formatWeightNumber(2000, 'kg')).toBe('1.000');

    expect(formatTravelDistance(24, 'mi')).toBe('24 mi');
    expect(formatTravelDistance(24, 'km')).toBe('36 km');
    expect(formatTravelSpeed(3, 'mi')).toBe('3 mph');
    expect(formatTravelSpeed(3, 'km')).toBe('4,5 km/h');
  });

  it('parses stored preferences safely and supports presets', () => {
    expect(parseMeasurements(null)).toEqual(IMPERIAL_MEASUREMENTS);
    expect(parseMeasurements('not-json')).toEqual(IMPERIAL_MEASUREMENTS);
    expect(parseMeasurements(JSON.stringify({ length: 'm', weight: 'kg', travel: 'km' }))).toEqual(METRIC_MEASUREMENTS);
    expect(parseMeasurements(JSON.stringify({ length: 'm', weight: 'invalid' }))).toEqual({
      length: 'm',
      weight: 'lb',
      travel: 'mi',
    });

    applyMeasurementPreset('metric');
    expect(getMeasurements()).toEqual(METRIC_MEASUREMENTS);
    expect(getMeasurementPreset(getMeasurements())).toBe('metric');

    setMeasurements({ weight: 'lb' });
    expect(getMeasurementPreset(getMeasurements())).toBe('custom');

    resetMeasurements();
    expect(getMeasurementPreset(getMeasurements())).toBe('imperial');
  });

  it('converts embedded measurement strings only when metric is enabled', () => {
    expect(formatMeasurementText('60 feet', IMPERIAL_MEASUREMENTS)).toBe('60 feet');
    expect(formatMeasurementText('60 feet', METRIC_MEASUREMENTS)).toBe('18 m');
    expect(formatMeasurementText('20/60 ft', METRIC_MEASUREMENTS)).toBe('6/18 m');
    expect(formatMeasurementText('1 mile', METRIC_MEASUREMENTS)).toBe('1,5 km');
    expect(formatMeasurementText('3 mph', METRIC_MEASUREMENTS)).toBe('4,5 km/h');
    expect(formatMeasurementText('10 lb', METRIC_MEASUREMENTS)).toBe('5 kg');
    expect(formatMeasurementText('Alcance 30 ft, peso 4 lb', METRIC_MEASUREMENTS)).toBe('Alcance 9 m, peso 2 kg');
  });
});
