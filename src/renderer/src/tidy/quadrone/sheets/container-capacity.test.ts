import { describe, expect, it } from 'vitest';
import { capacityPresentation } from './container-capacity';

describe('native container capacity', () => {
  const display = (value: number, max: number, unknownItems = 0) => capacityPresentation({type: 'weight', value, max, unknownItems});
  it('uses native severity thresholds and clamps the displayed meter', () => {
    expect(display(0, 30)).toMatchObject({percent: 0, severity: 'low', empty: true});
    expect(display(15, 30)).toMatchObject({percent: 50, severity: 'medium'});
    expect(display(27, 30)).toMatchObject({percent: 90, severity: 'high'});
    expect(display(40, 30)).toMatchObject({percent: 100, severity: 'exceeded'});
    expect(display(1, 0)).toMatchObject({percent: 100, severity: 'exceeded'});
  });
  it('does not represent unknown weight as an exact or empty total', () => {
    expect(display(0, 30, 2)).toMatchObject({current: '0+', partial: true, empty: false});
    expect(display(12, Infinity)).toMatchObject({percent: undefined, maximum: '∞', severity: 'low'});
    expect(display(NaN, 30)).toBeUndefined();
    expect(display(10, -1)).toBeUndefined();
  });
});


it('distinguishes actual known usage from the clamped meter and describes zero and unlimited limits', () => {
  expect(capacityPresentation({type:'weight',value:45,max:30})).toMatchObject({percent:100,usagePercent:150,usageLabel:'Uso: 150%',status:'Acima da capacidade'});
  expect(capacityPresentation({type:'items',value:2,max:4,units:'objects',unknownItems:1})).toMatchObject({units:'objects',usageLabel:'Uso conhecido: pelo menos 50%',status:'Total incompleto',note:'Capacidade parcial: há entradas sem quantidade conhecida.'});
  expect(capacityPresentation({type:'weight',value:0,max:0})).toMatchObject({percent:0,usageLabel:'Capacidade máxima zero'});
  expect(capacityPresentation({type:'weight',value:1,max:0})).toMatchObject({percent:100,status:'Acima da capacidade'});
  expect(capacityPresentation({type:'weight',value:1,max:Infinity})).toMatchObject({usageLabel:'Capacidade ilimitada',status:'Sem limite'});
  expect(capacityPresentation({type:'weight',max:30,units:'lb'})).toMatchObject({current:'—',maximum:'30',units:'lb',label:'— / 30 lb',percent:undefined});
});
