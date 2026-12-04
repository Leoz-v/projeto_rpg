import { Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  computeNextTargets,
  computePipOrigin,
  computeTemplateTargets,
  DEFAULT_TARGETING_SETTINGS,
  drawTargetReticle,
  parseHexColor,
  playerColorHex,
  resolveReticleColor,
  shouldReleaseOthers,
  shouldTargetOnLeftClick,
  targetingVisualSignature,
} from './targeting';

describe('targeting interaction logic', () => {
  it('handles Smart-Target modes (default, alt-click, always)', () => {
    expect(shouldTargetOnLeftClick({ mode: 'default', isGm: false, isOwner: false, altHeld: true })).toBe(false);
    expect(shouldTargetOnLeftClick({ mode: 'alt-click', isGm: false, isOwner: false, altHeld: false })).toBe(false);
    expect(shouldTargetOnLeftClick({ mode: 'alt-click', isGm: false, isOwner: false, altHeld: true })).toBe(true);
    expect(shouldTargetOnLeftClick({ mode: 'alt-click', isGm: true, isOwner: true, altHeld: true })).toBe(true);

    // Always Target: player left-clicks non-owned token -> target; owned token -> requires Alt
    expect(shouldTargetOnLeftClick({ mode: 'always', isGm: false, isOwner: false, altHeld: false })).toBe(true);
    expect(shouldTargetOnLeftClick({ mode: 'always', isGm: false, isOwner: true, altHeld: false })).toBe(false);
    expect(shouldTargetOnLeftClick({ mode: 'always', isGm: false, isOwner: true, altHeld: true })).toBe(true);
    // GM always requires Alt in Always Target mode
    expect(shouldTargetOnLeftClick({ mode: 'always', isGm: true, isOwner: true, altHeld: false })).toBe(false);
    expect(shouldTargetOnLeftClick({ mode: 'always', isGm: true, isOwner: true, altHeld: true })).toBe(true);
  });

  it('computes next targets for standard and sticky release behaviors with Shift modifier', () => {
    expect(shouldReleaseOthers('standard', false)).toBe(true);
    expect(shouldReleaseOthers('standard', true)).toBe(false);
    expect(shouldReleaseOthers('sticky', false)).toBe(false);
    expect(shouldReleaseOthers('sticky', true)).toBe(true);

    // Standard mode: replaces targets unless Shift is held
    expect(computeNextTargets(['a'], 'b', 'standard', false)).toEqual(['b']);
    expect(computeNextTargets(['a'], 'b', 'standard', true)).toEqual(['a', 'b']);
    expect(computeNextTargets(['a', 'b'], 'a', 'standard', true)).toEqual(['b']);
    expect(computeNextTargets(['a', 'b'], 'a', 'standard', false)).toEqual([]);

    // Sticky mode: accumulates targets unless Shift is held
    expect(computeNextTargets(['a'], 'b', 'sticky', false)).toEqual(['a', 'b']);
    expect(computeNextTargets(['a', 'b'], 'a', 'sticky', false)).toEqual(['b']);
    expect(computeNextTargets(['a', 'b'], 'c', 'sticky', true)).toEqual(['c']);
  });

  it('computes template targeting respecting release behavior and Shift', () => {
    // Standard without Shift: clears previous and targets all in template
    expect(computeTemplateTargets(['x'], ['a', 'b'], 'standard', false)).toEqual(['a', 'b']);
    // Standard with Shift: toggles each token in template without clearing previous
    expect(computeTemplateTargets(['x', 'a'], ['a', 'b'], 'standard', true)).toEqual(['x', 'b']);
    // Sticky without Shift: toggles each token in template
    expect(computeTemplateTargets(['x', 'a'], ['a', 'b'], 'sticky', false)).toEqual(['x', 'b']);
    // Sticky with Shift: clears previous and targets template tokens
    expect(computeTemplateTargets(['x', 'a'], ['a', 'b'], 'sticky', true)).toEqual(['a', 'b']);
  });
});

describe('targeting colors, pip layout, and reticle drawing', () => {
  it('resolves player colors, hex parsing, and reticle colors', () => {
    expect(parseHexColor('#ff9829')).toBe(0xff9829);
    expect(parseHexColor('invalid')).toBeNull();
    expect(playerColorHex('player-1')).toBe(playerColorHex('player-1'));

    const enemy = { ownerIds: [], characterId: null };
    const ally = { ownerIds: ['p2'], characterId: 'c1' };
    const own = { ownerIds: ['p1'], characterId: 'c1' };

    expect(resolveReticleColor(DEFAULT_TARGETING_SETTINGS, enemy, 'p1', false)).toBe(0xe74c3c);
    expect(resolveReticleColor(DEFAULT_TARGETING_SETTINGS, ally, 'p1', false)).toBe(0x4ea8de);
    expect(resolveReticleColor(DEFAULT_TARGETING_SETTINGS, own, 'p1', false)).toBe(0xff9829);
    expect(
      resolveReticleColor({ ...DEFAULT_TARGETING_SETTINGS, indicatorColor: '#00ff00' }, enemy, 'p1', false),
    ).toBe(0x00ff00);
    expect(
      resolveReticleColor({ ...DEFAULT_TARGETING_SETTINGS, usePlayerColor: true }, enemy, 'p1', false),
    ).toBe(playerColorHex('p1'));
  });

  it('computes pip origins for all 6 anchor positions and insidePips toggle', () => {
    const base = { pipSize: 10, pipOffset: 16, insidePips: false };
    expect(computePipOrigin(100, 100, 2, { ...base, pipPosition: 'topleft' })).toEqual({ x: 0, y: 0 });
    expect(computePipOrigin(100, 100, 2, { ...base, pipPosition: 'topright' })).toEqual({ x: 64, y: 0 });
    expect(computePipOrigin(100, 100, 2, { ...base, pipPosition: 'bottomleft' })).toEqual({ x: 0, y: 80 });
    expect(computePipOrigin(100, 100, 2, { ...base, pipPosition: 'bottomright' })).toEqual({ x: 64, y: 80 });
    expect(computePipOrigin(100, 100, 2, { ...base, pipPosition: 'centertop' })).toEqual({ x: 32, y: 0 });
    expect(computePipOrigin(100, 100, 2, { ...base, pipPosition: 'centerbottom' })).toEqual({ x: 32, y: 80 });
    expect(computePipOrigin(100, 100, 1, { ...base, pipPosition: 'topleft', insidePips: true })).toEqual({ x: 10, y: 10 });
  });

  it('draws all 6 procedural reticle styles with PixiJS Graphics without throwing', () => {
    const styles = ['default', 'crosshair1', 'crosshair2', 'bullseye1', 'bullseye2', 'better-target'] as const;
    for (const style of styles) {
      const g = new Graphics();
      expect(() => {
        drawTargetReticle(g, 100, style, 0xff9829);
      }).not.toThrow();
      g.destroy();
    }
    expect(targetingVisualSignature(DEFAULT_TARGETING_SETTINGS)).toBe(
      targetingVisualSignature({ ...DEFAULT_TARGETING_SETTINGS }),
    );
  });
});
