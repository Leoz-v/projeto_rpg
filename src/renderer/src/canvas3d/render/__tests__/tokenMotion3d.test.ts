import { getAttributeData } from '@pixi/3d';
import { describe, expect, it } from 'vitest';
import { TokenGlide } from '../../../canvas/token-glide';
import { computeSignedVolume } from '../meshWinding';
import { grabHand, handPose, moveHand, stepPose, stepTiming } from '../tokenMotion3d';
import { plinthGeometry } from '../tokenPlinth';

const at = (x: number, y = 0) => ({ x, y });

describe('3D tabletop pieces', () => {
  it.each([true, false])('keeps a solid base within its footprint (square %s)', square => {
    const geometry = plinthGeometry(square);
    const points = getAttributeData(geometry, 'aPosition', 3);
    const normals = getAttributeData(geometry, 'aNormal', 3);
    expect(computeSignedVolume(points, geometry.indices)).toBeGreaterThan(0.5);
    expect(normals.length).toBe(points.length);
    const heights = points.filter((_, i) => i % 3 === 1);
    expect(Math.min(...heights)).toBe(0);
    expect(Math.max(...heights)).toBe(1);
    expect(points.every((v, i) => i % 3 === 1 || Math.abs(v) <= 0.5)).toBe(true);
    geometry.destroy(true);
  });

  it('lifts before crossing, rocks forward and rests on the destination', () => {
    const glide = new TokenGlide(() => false, stepTiming);
    glide.moveTo('a', at(0), at(100), 0);
    const duration = stepTiming.duration(1);
    const poseAt = (t: number) => stepPose(1.5, glide.motion('a', duration * t)!);
    expect(glide.at('a', duration * 0.09)).toEqual(at(0));
    expect(poseAt(0.09).y).toBeGreaterThan(0);
    expect(poseAt(0.25).roll).toBeGreaterThan(0);
    expect(poseAt(0.75).roll).toBeLessThan(0);
    expect(poseAt(1).y).toBeCloseTo(0);
    expect(glide.at('a', duration)).toEqual(at(100));
    expect(glide.motion('a', duration)).toBeUndefined();
  });

  it('finishes the current step on key repeat and coalesces subsequent targets', () => {
    const glide = new TokenGlide(() => false, stepTiming);
    glide.moveTo('a', at(0), at(100), 0);
    glide.moveTo('a', at(1), at(200), 45);
    glide.moveTo('a', at(10), at(300), 90);
    expect(glide.targetOf('a')).toEqual(at(300));
    expect(glide.at('a', stepTiming.duration(1))).toEqual(at(100));
    expect(glide.at('a', 660)).toEqual(at(300));
    expect(glide.playing).toBe(false);
  });

  it('lifts with travel, trails the hand and changes lean when the hand reverses', () => {
    const grip = grabHand(0);
    moveHand(grip, 1.5, 0.6, 0, 0);
    const first = handPose(1.5, grip, 0)!;
    expect(first.y).toBeGreaterThan(0.4);
    expect(first.x).toBeLessThan(0);
    expect(first.roll).toBeLessThan(0);
    moveHand(grip, 1.5, -0.6, 0, 50);
    const reversed = handPose(1.5, grip, 50)!;
    expect(reversed.x).toBeGreaterThan(0);
    expect(reversed.roll).toBeGreaterThan(0);
    expect(Math.abs(handPose(1.5, grip, 600)!.x)).toBeLessThan(0.005);
  });

  it('preserves the release pose and falls immediately without a second pickup', () => {
    const grip = grabHand(0);
    moveHand(grip, 1.5, 1, 0, 150);
    const held = handPose(1.5, grip, 150)!;
    const drop = { ...held, kind: 'drop' as const, start: 150 };
    expect(handPose(1.5, drop, 150)).toEqual(held);
    expect(handPose(1.5, drop, 200)!.y).toBeLessThan(held.y);
    expect(handPose(1.5, drop, 255)!.y).toBe(0);
    expect(handPose(1.5, drop, 350)).toBeNull();
  });

  it('lands at every confirmed dot even across long legs and repeated snapshots', () => {
    const glide = new TokenGlide(() => false, stepTiming);
    const path = [at(100), at(100, 2000), at(200, 2000)];
    const finish = glide.prepareRoute('a', at(0), path);
    expect(glide.moveTo('a', at(0), at(0), 0)).toEqual(at(0));
    expect(glide.playing).toBe(false);
    glide.moveTo('a', at(0), path[2]!, 10);
    finish(null);
    expect(glide.targetOf('a')).toEqual(path[2]);
    glide.moveTo('a', at(10), path[2]!, 90);
    expect(glide.at('a', 310)).toEqual(path[0]);
    expect(glide.at('a', 330)).toEqual(path[0]);
    expect(glide.motion('a', 500)?.to).toEqual(path[1]);
    expect(glide.at('a', 980)).toEqual(path[1]);
    expect(glide.at('a', 1350)).toEqual(path[2]);
    expect(glide.playing).toBe(false);
  });

  it('waits for confirmation on loops and skips rejected, interrupted and reduced-motion routes', () => {
    const glide = new TokenGlide(() => false, stepTiming);
    const path = [at(100), at(0)];
    glide.prepareRoute('a', at(0), path)('rejected');
    const cancelled = glide.prepareRoute('b', at(0), path);
    glide.stop('b');
    cancelled(null);
    const confirm = glide.prepareRoute('c', at(0), path);
    expect(glide.playing).toBe(false);
    confirm(null);
    expect(glide.ids()).toEqual(['c']);
    const reduced = new TokenGlide(() => true, stepTiming);
    reduced.prepareRoute('d', at(0), path)(null);
    expect(reduced.playing).toBe(false);
  });
});
