import { describe, expect, it } from 'vitest';
import { artworkSize, classifyArtwork } from './token-artwork';

const SIDE = 64;

function draw(alphaAt: (x: number, y: number) => number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) pixels[(y * SIDE + x) * 4 + 3] = alphaAt(x, y);
  return pixels;
}
const kindOf = (alphaAt: (x: number, y: number) => number) => classifyArtwork(draw(alphaAt), SIDE, SIDE);
const half = SIDE / 2;

describe('classifyArtwork', () => {
  it('keeps an opaque picture as a portrait', () => {
    expect(kindOf(() => 255)).toBe('portrait');
  });

  it('recognizes a round token that touches the edges', () => {
    expect(kindOf((x, y) => (Math.hypot(x + 0.5 - half, y + 0.5 - half) <= half ? 255 : 0))).toBe('ready');
  });

  it('recognizes a top-down figure whose weapon reaches a corner', () => {
    expect(kindOf((x, y) => (Math.abs(x - y) < 5 ? 255 : 0))).toBe('ready');
  });

  it('ignores a faint shadow around the figure', () => {
    expect(kindOf((x, y) => (Math.hypot(x - half, y - half) < 20 ? 255 : 30))).toBe('ready');
  });

  it('keeps a bust cropped at the bottom as a portrait', () => {
    expect(kindOf((x, y) => (y > half && x > 6 && x < 58 ? 255 : 0))).toBe('portrait');
  });
});

describe('artworkSize', () => {
  it('fills the area with a portrait and fits ready artwork, without distortion', () => {
    expect(artworkSize('portrait', 200, 100, 80)).toEqual({ width: 160, height: 80 });
    expect(artworkSize('ready', 200, 100, 80)).toEqual({ width: 80, height: 40 });
    expect(artworkSize('ready', 100, 200, 80)).toEqual({ width: 40, height: 80 });
  });

  it('survives an image without dimensions', () => {
    expect(artworkSize('portrait', 0, 0, 80)).toEqual({ width: 80, height: 80 });
  });
});
