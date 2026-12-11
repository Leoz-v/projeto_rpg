import { describe, expect, it } from 'vitest';
import type { Creature } from 'rules-engine/schemas';
import { multiattackRows } from './Multiattack';

type Action = Creature['actions'][number];
const compound = (id: string, activation: 'action' | 'legendary' = 'action'): Action => ({
  id, name: id, kind: 'text', activation, description: id,
  multiattack: { options: [{ steps: [{ count: 2, actions: ['rend'] }] }] },
});

describe('structured multiattack rows', () => {
  it('matches the default ordinary action and preserves each explicit legendary action', () => {
    const plain: Action = { id: 'flavor', name: 'Flavor', kind: 'text', activation: 'action', description: 'Text only' };
    expect(multiattackRows([plain, compound('first'), compound('second'), compound('legendary_a', 'legendary'), compound('legendary_b', 'legendary')]).map(action => action.id))
      .toEqual(['first', 'legendary_a', 'legendary_b']);
  });

  it('does not require an ordinary multiattack for a legendary compound action', () => {
    expect(multiattackRows([compound('legendary_a', 'legendary')]).map(action => action.id)).toEqual(['legendary_a']);
    expect(multiattackRows([])).toEqual([]);
  });
});
