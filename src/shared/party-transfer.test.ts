import { describe, expect, it } from 'vitest';
import { planPartyArrival } from './party-transfer';

describe('planPartyArrival', () => {
  const giant = { id: 'giant', size: 'large' } as const;
  const scout = { id: 'scout', size: 'medium' } as const;
  const arrival = { x: 0, y: 0 };

  it('reserves a full footprint and avoids occupants at non-grid coordinates', () => {
    expect(planPartyArrival({ width: 4, height: 3 }, arrival, [giant, scout], [
      { size: 'medium', position: { x: 200, y: 20 } },
    ])).toEqual([{ tokenId: 'giant', position: arrival }, { tokenId: 'scout', position: { x: 0, y: 200 } }]);
  });

  it('rejects off-grid arrivals, repeated tokens and groups that do not fit', () => {
    expect(planPartyArrival({ width: 2, height: 2 }, arrival, [giant, scout], [])).toBeNull();
    expect(planPartyArrival({ width: 8, height: 8 }, { x: 17, y: 0 }, [giant], [])).toBeNull();
    expect(planPartyArrival({ width: 8, height: 8 }, arrival, [scout, scout], [])).toBeNull();
  });
});
