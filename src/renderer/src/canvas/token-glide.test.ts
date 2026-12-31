import { describe, expect, it } from 'vitest';
import { TokenGlide } from './token-glide';

const at = (x: number, y = 0) => ({ x, y });

describe('TokenGlide', () => {
  it('slides to the destination and rests exactly there', () => {
    const glide = new TokenGlide(() => false);
    expect(glide.moveTo('a', at(0), at(200), 1000)).toEqual(at(0));
    expect(glide.targetOf('a')).toEqual(at(200));
    const middle = glide.at('a', 1080);
    expect(middle?.x).toBeGreaterThan(0);
    expect(middle?.x).toBeLessThan(200);
    expect(glide.at('a', 5000)).toEqual(at(200));
    expect(glide.playing).toBe(false);
    expect(glide.targetOf('a')).toBeUndefined();
  });

  it('does not restart when the same destination arrives again', () => {
    const glide = new TokenGlide(() => false);
    glide.moveTo('a', at(0), at(200), 0);
    const before = glide.at('a', 100);
    expect(glide.moveTo('a', before ?? at(0), at(200), 100)).toEqual(before);
    expect(glide.at('a', 1000)).toEqual(at(200));
  });

  it('continues from where the token is when the destination changes', () => {
    const glide = new TokenGlide(() => false);
    glide.moveTo('a', at(0), at(100), 0);
    const midway = glide.at('a', 80) ?? at(0);
    expect(glide.moveTo('a', midway, at(200), 80)).toEqual(midway);
    expect(glide.at('a', 80)).toEqual(midway);
  });

  it('places directly with reduced motion, when far, or when nothing moved', () => {
    expect(new TokenGlide(() => true).moveTo('a', at(0), at(100), 0)).toEqual(at(100));
    const glide = new TokenGlide(() => false);
    expect(glide.moveTo('a', at(0), at(5000), 0)).toEqual(at(5000));
    expect(glide.moveTo('a', at(100), at(100), 0)).toEqual(at(100));
    expect(glide.playing).toBe(false);
  });

  it('never slides a teleport, whichever notice comes first', () => {
    const glide = new TokenGlide(() => false);
    glide.jump('a', 0);
    expect(glide.moveTo('a', at(0), at(300), 10)).toEqual(at(300));
    glide.moveTo('b', at(0), at(300), 10);
    glide.jump('b', 20);
    expect(glide.at('b', 20)).toBeUndefined();
    expect(glide.moveTo('a', at(300), at(400), 5000)).toEqual(at(300));
  });
});
