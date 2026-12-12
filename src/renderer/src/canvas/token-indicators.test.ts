import { describe, expect, it } from 'vitest';
import { TOKEN_MARKER_PLANE_SCALE, TOKEN_SELECTION_MARKER, tokenTargetMarker } from './token-indicators';

describe('token marker geometry', () => {
  it('frames the portrait with an outline instead of drawing across the face', () => {
    for (const part of TOKEN_SELECTION_MARKER) {
      expect(part).toMatchObject({ kind: 'circle', x: 0, y: 0 });
      if (part.kind !== 'circle') throw new Error('Invalid selection outline');
      expect(part.radius - part.width / 2).toBeGreaterThan(0.455);
      expect(part.radius + part.width / 2).toBeLessThan(0.54);
    }
  });

  it('keeps the target badge clear of the portrait center and within the 3D texture', () => {
    const parts = tokenTargetMarker(0xe74c3c);
    const [badge] = parts;
    if (badge?.kind !== 'circle') throw new Error('Missing target badge');
    expect(badge.x - badge.radius - badge.width / 2).toBeGreaterThan(0.45);
    expect(badge.x + badge.radius + badge.width / 2).toBeLessThan(TOKEN_MARKER_PLANE_SCALE / 2);
    expect(Math.abs(badge.y) + badge.radius + badge.width / 2).toBeLessThan(0.4);
    expect(parts.filter(part => part.kind === 'line')).toHaveLength(4);
  });
});
