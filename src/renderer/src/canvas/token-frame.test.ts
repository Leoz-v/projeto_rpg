import { describe, expect, it } from 'vitest';
import { artworkSpan, DEFAULT_TOKEN_LOOK, placeArtwork, resolveArtworkKind, TOKEN_FRAMES } from './token-frame';

describe('token frame', () => {
  it('centers an unadjusted portrait in the frame window', () => {
    expect(placeArtwork('portrait', DEFAULT_TOKEN_LOOK, 200, 100, 100)).toEqual({ width: 168, height: 84, x: 0, y: 0 });
  });

  it('applies zoom and offset in proportion to the token', () => {
    const look = { ...DEFAULT_TOKEN_LOOK, zoom: 150, offsetX: 10, offsetY: -20 };
    expect(placeArtwork('ready', look, 100, 100, 200)).toEqual({ width: 300, height: 300, x: 20, y: -40 });
  });

  it('reserves room for ready artwork that leaves the token, never for a cropped portrait', () => {
    const look = { ...DEFAULT_TOKEN_LOOK, zoom: 150, offsetX: 10 };
    expect(artworkSpan('ready', look)).toBeCloseTo(1.7);
    expect(artworkSpan('ready', { ...look, zoom: 50, offsetX: 0 })).toBe(1);
    expect(artworkSpan('portrait', look)).toBe(1);
  });

  it('lets the manual choice win over the detection', () => {
    expect(resolveArtworkKind({ ...DEFAULT_TOKEN_LOOK, style: 'ready' }, null)).toBe('ready');
    expect(resolveArtworkKind({ ...DEFAULT_TOKEN_LOOK, style: 'portrait' }, null)).toBe('portrait');
  });

  it('keeps every frame inside the token', () => {
    for (const frame of Object.values(TOKEN_FRAMES)) {
      for (const ring of [...frame.under, ...frame.over]) expect(ring.radius + ring.width / 2).toBeLessThanOrEqual(0.5);
      expect(frame.picture).toBeLessThanOrEqual(frame.base);
    }
  });
});
