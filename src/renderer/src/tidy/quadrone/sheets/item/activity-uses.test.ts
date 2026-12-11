import { describe, expect, it } from 'vitest';
import { activityUsesLabel } from './activity-uses';

describe('activity usage snapshots', () => {
  it('distinguishes a shared item pool from independent activity uses', () => {
    expect(activityUsesLabel({ available: 0, max: 7, scope: 'item', recovery: 'Amanhecer: 1d6+1' })).toEqual({ text: '0/7', title: 'Cargas compartilhadas do item · 0/7 · Amanhecer: 1d6+1' });
    expect(activityUsesLabel({ available: 2, max: 3, scope: 'activity' })).toEqual({ text: '2/3', title: 'Usos da atividade · 2/3' });
  });
  it('leaves unavailable or invalid snapshots blank', () => {
    expect(activityUsesLabel(undefined)).toBeUndefined();
    for (const available of [-1, 1.5, 8, NaN]) expect(activityUsesLabel({ available, max: 7, scope: 'item' })).toBeUndefined();
  });
});
