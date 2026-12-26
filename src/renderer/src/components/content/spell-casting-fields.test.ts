import { describe, expect, it } from 'vitest';
import { castingAmountText, spellCastingDisplay, parseCastingField, changeCastingAmount, changeCastingUnit, changeCastingCondition, changeDurationLimit, changeDurationConcentration } from '../../spell-casting-fields';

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
    expect(changeCastingCondition('1 reaction (when hit)', 'when hit (by magic)')).toBe('1 reaction (when hit (by magic))');
    expect(changeCastingUnit('castingTime', '1 reaction (when hit)', 'action')).toBe('Action (when hit)');
  });

  it('generates canonical engine strings only when an explicit edit is made', () => {
    expect(changeCastingUnit('castingTime', '10 minutes', 'action')).toBe('Action');
    expect(changeCastingUnit('range', 'Touch', 'feet')).toBe('1 foot');
    expect(changeCastingUnit('duration', 'Instantaneous', 'minute', true)).toBe('Concentration, up to 1 minute');
    expect(changeDurationLimit('Concentration up to 10 minutes', false)).toBe('Concentration, 10 minutes');
    expect(changeDurationLimit('1 minute', true)).toBe('Up to 1 minute');
  });

  it('recognizes Studio unit abbreviations and preserves them on edits', () => {
    for (const [value,unit,expected] of [
      ['1 mi','mile','2 mi'],['1.5 m','meter','2 m'],['3 km','kilometer','2 km'],
      ['4 meters','meter','2 meters'],['2 kilometres','kilometer','2 kilometres'],
    ] as const) {
      expect(parseCastingField('range',value)?.unit).toBe(unit);
      expect(changeCastingAmount('range',value,2)).toBe(expected);
    }
    expect(changeCastingUnit('castingTime','1 minute','month')).toBe('1 month');
  });

  it('round trips fractional numbers and never emits exponent notation', () => {
    for(const field of ['range','duration','castingTime'] as const) {
      const value=field==='range'?'0.5 mi': '1.5 hours';
      const parsed=parseCastingField(field,value);
      expect(parsed?.amount).toBe(field==='range'?0.5:1.5);
      const updated=changeCastingAmount(field,value,0.0000002);
      expect(updated).toMatch(/^0\.0000002 /);
      expect(parseCastingField(field,updated)?.amount).toBe(0.0000002);
      expect(changeCastingAmount(field,updated,0)).toBe(updated);
      expect(changeCastingAmount(field,updated,Number.NaN)).toBe(updated);
    }
    expect(changeCastingAmount('duration','1 hour',1.5)).toBe('1.5 hours');
    expect(changeCastingAmount('range','1 ft',Number.MIN_VALUE)).not.toContain('e-');
    expect(parseCastingField('range',changeCastingAmount('range','1 ft',Number.MIN_VALUE))?.amount).toBe(Number.MIN_VALUE);
  });

  it('edits balanced conditions on numeric, special and nested expressions without loss', () => {
    expect(parseCastingField('castingTime','1 minute (only at night)')).toMatchObject({unit:'minute',amount:1,condition:'only at night'});
    expect(changeCastingAmount('castingTime','1 minute (only at night)',2)).toBe('2 minutes (only at night)');
    expect(parseCastingField('castingTime','1 reaction (when hit (by a weapon))')?.condition).toBe('when hit (by a weapon)');
    expect(changeCastingCondition('1 reaction (when hit (by a weapon))','when hit (by a spell)')).toBe('1 reaction (when hit (by a spell))');
    expect(changeCastingUnit('castingTime','1 minute (only at night)','hour')).toBe('1 hour (only at night)');
    expect(changeCastingCondition('Special','in a dream','duration')).toBe('Special (in a dream)');
    expect(changeCastingCondition('Self (10-foot radius)','within a circle','range')).toBe('Self (within a circle)');
    expect(parseCastingField('castingTime','Action (first) or 8 hours (second)')).toBeUndefined();
  });

  it('synchronizes concentration on explicit flag edits only', () => {
    expect(changeDurationConcentration('1 hour',true)).toBe('Concentration, up to 1 hour');
    expect(changeDurationConcentration('Concentration up to 10 minutes',false)).toBe('Up to 10 minutes');
    expect(changeDurationConcentration('Concentration, up to 10 minutes',true)).toBe('Concentration, up to 10 minutes');
    expect(changeDurationConcentration('Concentration, 1 hour',false)).toBe('1 hour');
    expect(changeDurationConcentration('Until dispelled',true)).toBe('Until dispelled');
    expect(changeDurationConcentration('até o amanhecer',true)).toBe('até o amanhecer');
    expect(changeDurationConcentration('1 minute (while singing)',true)).toBe('Concentration, up to 1 minute (while singing)');
  });

  it('does not coerce complex or foreign-language imported values', () => {
    expect(parseCastingField('castingTime', 'Action (Overgrowth) or 8 hours (Enrichment)')).toBeUndefined();
    expect(parseCastingField('range', 'Self (15-foot cone)')?.condition).toBe('15-foot cone');
    expect(parseCastingField('duration', 'até o amanhecer')).toBeUndefined();
    expect(changeCastingAmount('duration', 'até o amanhecer', 10)).toBe('até o amanhecer');
  });
});

describe('localized spell presentation only',()=>{
  it.each([
    ['castingTime','Action','Ação'],['castingTime','1 bonus action','Ação bônus'],
    ['castingTime','Reaction, when hit','Reação, when hit'],
    ['castingTime','1.5 hours (at night)','1,5 horas (at night)'],
    ['castingTime','1 minute','1 minuto'],
    ['range','150 feet','150 ft'],['range','Self (15-foot cone)','Pessoal (15-foot cone)'],
    ['range','1.50 metres','1,50 m'],['range','0.0000002 mi','0,0000002 mi'],
    ['duration','Instantaneous','Instantânea'],['duration','Concentration, up to 10 minutes','Concentração, até 10 minutos'],
    ['duration','Concentration up to 1 hour','Concentração, até 1 hora'],['duration','Up to 1 round','Até 1 rodada'],
    ['duration','Until dispelled or triggered','Até ser dissipada ou ativada'],
    ['castingTime','Action (first) or 8 hours (second)','Action (first) or 8 hours (second)'],
    ['duration','até o amanhecer','até o amanhecer'],
  ] as const)('displays %s %s as %s', (field,value,expected)=>{
    expect(spellCastingDisplay(field,value)).toBe(expected);
    const parsed=parseCastingField(field,value);
    if(parsed)expect(changeCastingUnit(field,value,parsed.unit)).toBe(value);
  });
  it('shows authoritative flags without duplicating declared text or rounding quantities',()=>{
    expect(spellCastingDisplay('castingTime','Action',{ritual:true})).toBe('Ação, Ritual');
    expect(spellCastingDisplay('castingTime','Action (ritual)',{ritual:true})).toBe('Ação (ritual)');
    expect(spellCastingDisplay('duration','1 minute',{concentration:true})).toBe('1 minuto · Concentração');
    expect(spellCastingDisplay('duration','Concentration, up to 1 minute',{concentration:true})).toBe('Concentração, até 1 minuto');
    const parsed=parseCastingField('range','0.0000002 mi');
    expect(parsed&&castingAmountText(parsed)).toBe('0.0000002');
    expect(spellCastingDisplay('duration',undefined)).toBeUndefined();
  });
});
