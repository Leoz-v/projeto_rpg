import { describe, expect, it } from 'vitest';
import { parseCastingField, changeCastingAmount, changeCastingUnit, changeCastingCondition, changeDurationLimit } from './spell-casting-fields';

describe('native spell casting controls', () => {
  it.each([
    ['castingTime', 'Action', 'action'], ['castingTime', '1 action', 'action'],
    ['castingTime', '1 reaction (when struck)', 'reaction'],
    ['castingTime', 'Bonus Action, immediately after hitting', 'bonus'],
    ['castingTime', '10 minutes', 'minute'], ['range', '60 ft', 'feet'],
    ['range', '60 feet', 'feet'], ['range', '1 mile', 'mile'],
    ['range', 'Self', 'self'], ['range', 'Unlimited', 'unlimited'],
    ['duration', 'Concentration up to 10 minutes', 'minute'],
    ['duration', 'Until dispelled or triggered', 'dispelledTriggered'],
    ['duration', 'Instantaneous', 'instant'], ['duration', '5 seconds', 'second'],
  ] as const)('recognizes %s %s without rewriting it', (field, value, unit) => {
    expect(parseCastingField(field, value)?.unit).toBe(unit);
    expect(changeCastingUnit(field, value, unit)).toBe(value);
  });

  it('preserves native range spelling and duration prefixes when changing quantities', () => {
    expect(changeCastingAmount('range', '60 ft', 30)).toBe('30 ft');
    expect(changeCastingAmount('range', '60 feet', 30)).toBe('30 feet');
    expect(changeCastingAmount('duration', 'Concentration up to 10 minutes', 1)).toBe('Concentration up to 1 minute');
    expect(changeCastingAmount('duration', 'Up to 1 hour', 3)).toBe('Up to 3 hours');
    expect(changeCastingAmount('castingTime', '1 minute', 5)).toBe('5 minutes');
  });

  it('retains imported condition delimiters and prose during trigger edits', () => {
    expect(parseCastingField('castingTime', 'Reaction, when hit')?.condition).toBe('when hit');
    expect(parseCastingField('castingTime', '1 reaction (quando sofrer dano)')?.condition).toBe('quando sofrer dano');
    expect(changeCastingCondition('1 reaction (quando sofrer dano)', 'if struck')).toBe('1 reaction (if struck)');
    expect(changeCastingCondition('Reaction, when hit', 'when falling')).toBe('Reaction, when falling');
    expect(changeCastingCondition('Reaction, when hit', '')).toBe('Reaction');
    expect(changeCastingCondition('Reaction', 'when hit')).toBe('Reaction, when hit');
    expect(changeCastingCondition('1 reaction (when hit)', 'when hit (by magic)')).toBe('1 reaction, when hit (by magic)');
    expect(changeCastingUnit('castingTime', '1 reaction (when hit)', 'action')).toBe('Action, when hit');
  });

  it('generates canonical engine strings only when an explicit edit is made', () => {
    expect(changeCastingUnit('castingTime', '10 minutes', 'action')).toBe('Action');
    expect(changeCastingUnit('range', 'Touch', 'feet')).toBe('1 foot');
    expect(changeCastingUnit('duration', 'Instantaneous', 'minute', true)).toBe('Concentration, up to 1 minute');
    expect(changeDurationLimit('Concentration up to 10 minutes', false)).toBe('Concentration, 10 minutes');
    expect(changeDurationLimit('1 minute', true)).toBe('Up to 1 minute');
  });

  it('does not coerce complex or foreign-language imported values', () => {
    expect(parseCastingField('castingTime', 'Action (Overgrowth) or 8 hours (Enrichment)')).toBeUndefined();
    expect(parseCastingField('range', 'Self (15-foot cone)')).toBeUndefined();
    expect(parseCastingField('duration', 'até o amanhecer')).toBeUndefined();
    expect(changeCastingAmount('duration', 'até o amanhecer', 10)).toBe('até o amanhecer');
  });
});
