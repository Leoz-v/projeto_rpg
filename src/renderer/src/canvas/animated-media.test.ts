import { describe, expect, it } from 'vitest';
import { isAnimatedWebp } from './animated-media';

function makeWebp(chunkFourCC: string, vp8xFlags = 0, extra = ''): Uint8Array {
  const buf = Buffer.alloc(64);
  buf.write('RIFF', 0, 'ascii');
  buf.write('WEBP', 8, 'ascii');
  buf.write(chunkFourCC, 12, 'ascii');
  buf[20] = vp8xFlags;
  if (extra) buf.write(extra, 30, 'ascii');
  return new Uint8Array(buf);
}

describe('isAnimatedWebp', () => {
  it('detects VP8X animated WebP via animation flag bit (0x02)', () => {
    expect(isAnimatedWebp(makeWebp('VP8X', 0x12))).toBe(true);
    expect(isAnimatedWebp(makeWebp('VP8X', 0x02))).toBe(true);
  });

  it('detects animated WebP via ANIM chunk marker', () => {
    expect(isAnimatedWebp(makeWebp('VP8X', 0x00, 'ANIM'))).toBe(true);
  });

  it('returns false for static WebP and non-WebP buffers', () => {
    expect(isAnimatedWebp(makeWebp('VP8 ', 0x00))).toBe(false);
    expect(isAnimatedWebp(makeWebp('VP8L', 0x00))).toBe(false);
    expect(isAnimatedWebp(makeWebp('VP8X', 0x10))).toBe(false);
    expect(isAnimatedWebp(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(false);
  });
});
