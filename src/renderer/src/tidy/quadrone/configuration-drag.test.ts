import {describe,it,expect} from 'vitest';
import {validConfigurationOrder} from './features/configuration-drag';
describe('configuration drag contracts',()=>{
  it('requires a unique ordered set of valid identities',()=>{
    expect(validConfigurationOrder(['a','b'])).toBe(true);
    expect(validConfigurationOrder(['a','a'])).toBe(false);
    expect(validConfigurationOrder(['a',' '])).toBe(false);
  });
});
