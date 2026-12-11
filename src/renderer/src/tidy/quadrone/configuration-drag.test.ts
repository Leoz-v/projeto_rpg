import {describe,it,expect} from 'vitest';
import {CONFIGURATION_SORT_MIME,currentConfigurationDrag,validConfigurationOrder} from './features/configuration-drag';
import {TIDY_DRAG_MIME} from './features/drag-and-drop';
import {FAVORITE_SORT_MIME,PIN_SORT_MIME} from './features/favorite-order';
describe('configuration drag contracts',()=>{
  it('requires a unique ordered set of valid identities',()=>{
    expect(validConfigurationOrder(['a','b'])).toBe(true);
    expect(validConfigurationOrder(['a','a'])).toBe(false);
    expect(validConfigurationOrder(['a',' '])).toBe(false);
  });
  it('rejects stale, foreign and malformed list payloads',()=>{
    const drag={id:'a',order:['a','b']};
    expect(currentConfigurationDrag(drag,['a','b'],[CONFIGURATION_SORT_MIME])).toBe(true);
    for(const order of [['b','a'],['a'],['a','b','c'],['a','a']])expect(currentConfigurationDrag(drag,order,[CONFIGURATION_SORT_MIME])).toBe(false);
    for(const type of ['text/plain',TIDY_DRAG_MIME,FAVORITE_SORT_MIME,PIN_SORT_MIME])expect(currentConfigurationDrag(drag,['a','b'],[type])).toBe(false);
    expect(currentConfigurationDrag(null,['a','b'],[CONFIGURATION_SORT_MIME])).toBe(false);
  });
});
