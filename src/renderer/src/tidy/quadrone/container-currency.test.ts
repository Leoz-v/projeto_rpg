import { describe, expect, it } from 'vitest';
import { resolveContainerCurrencyEdit, containerCurrencyEditResult } from './sheets/container-currency';

describe('container currency edits', () => {
  const currency = { pp: 1, gp: 5, ep: 0, sp: 9, cp: 0 };

  it('merges only the edited denomination into current host values', () => {
    expect(resolveContainerCurrencyEdit(currency, { key: 'gp', text: '12', original: 5 }))
      .toEqual({ ...currency, gp: 12 });
  });

  it('does not overwrite a newer value for the same denomination', () => {
    expect(resolveContainerCurrencyEdit(currency, { key: 'gp', text: '12', original: 4 })).toBeNull();
  });

  it('rejects malformed, unsafe and unchanged values', () => {
    for (const value of ['-6', '+', '=', '1.5', '1e4', 'abc', '9007199254740992', '5']) {
      expect(resolveContainerCurrencyEdit(currency, { key: 'gp', text: value, original: 5 })).toBeNull();
    }
  });

  it('allows clearing an existing denomination to zero', () => {
    expect(resolveContainerCurrencyEdit(currency, { key: 'gp', text: '', original: 5 }))
      .toEqual({ ...currency, gp: 0 });
  });
});


it('applies signed changes to current balances and detects stale absolute replacements', () => {
  const currency = { pp:1,gp:8,ep:0,sp:9,cp:0 };
  expect(containerCurrencyEditResult(currency,{key:'gp',text:'+2',original:5})).toEqual({status:'updated',currency:{...currency,gp:10}});
  expect(containerCurrencyEditResult(currency,{key:'gp',text:'-3',original:5})).toEqual({status:'updated',currency:{...currency,gp:5}});
  expect(containerCurrencyEditResult(currency,{key:'gp',text:'=3',original:5})).toEqual({status:'conflict'});
  expect(containerCurrencyEditResult(currency,{key:'gp',text:'=3',original:8})).toEqual({status:'updated',currency:{...currency,gp:3}});
  expect(containerCurrencyEditResult(currency,{key:'gp',text:'-9',original:8})).toEqual({status:'invalid'});
  expect(containerCurrencyEditResult({...currency,gp:Number.MAX_SAFE_INTEGER},{key:'gp',text:'+1',original:8})).toEqual({status:'invalid'});
  expect(containerCurrencyEditResult(currency,{key:'gp',text:'+0',original:8})).toEqual({status:'unchanged'});
});
