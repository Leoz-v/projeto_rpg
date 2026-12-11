import { describe, expect, it } from 'vitest';
import { inventoryReferenceDescription } from './item-reference';

describe('inventory favorite reference provenance', () => {
  it('uses the current instance projection, not a shared or base definition ID', () => {
    const details = {
      'instance-a': { definition: { description: '  First instance.  ' }, base: { description: 'Base entry.' } },
      'instance-b': { definition: { description: 'Second instance.' } },
      'definition-id': { definition: { description: 'Catalog description.' } },
    };
    expect(inventoryReferenceDescription(details, 'instance-a')).toBe('First instance.');
    expect(inventoryReferenceDescription(details, 'instance-b')).toBe('Second instance.');
    expect(inventoryReferenceDescription(details, 'missing-instance')).toBeUndefined();
  });

  it('does not invent text from missing, nontext, or inherited properties', () => {
    const inherited = Object.create({ description: 'Not an own field.' }) as object;
    expect(inventoryReferenceDescription(undefined, 'instance')).toBeUndefined();
    expect(inventoryReferenceDescription({ one: { definition: { name: 'Only a name' } } }, 'one')).toBeUndefined();
    expect(inventoryReferenceDescription({ one: { definition: { description: ['not text'] } } }, 'one')).toBeUndefined();
    expect(inventoryReferenceDescription({ one: { definition: { description: ' ' } } }, 'one')).toBeUndefined();
    expect(inventoryReferenceDescription({ one: { definition: inherited } }, 'one')).toBeUndefined();
    expect(inventoryReferenceDescription({}, 'constructor')).toBeUndefined();
  });
});
