import { describe, expect, it } from 'vitest';
import { cueKey, type FxCue, renderCue, renderRoom, ROOM } from './fx-sound';

const ELEMENTS = ['steel', 'fire', 'frost', 'storm', 'sonic', 'ooze', 'holy', 'shadow', 'arcane'] as const;
const CUES: FxCue[] = [
  ...(['blade', 'point', 'club', 'arrow'] as const).flatMap((weapon) => (['swing', 'launch', 'hit'] as const).map((moment): FxCue => ({ moment, element: 'steel', weapon }))),
  ...ELEMENTS.flatMap((element) => (['swing', 'launch', 'hit', 'area'] as const).map((moment): FxCue => ({ moment, element }))),
  ...ELEMENTS.map((element): FxCue => ({ moment: 'hit', element, strong: true })),
  { moment: 'heal', element: 'holy' }, { moment: 'shield', element: 'arcane' }, { moment: 'teleport', element: 'arcane' },
  { moment: 'crush', element: 'steel' }, { moment: 'approach', element: 'fire' },
];
const RATE = 8000;

describe('synthesized effect sounds', () => {
  const peakOf = (side: Float32Array) => side.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);

  it('are audible, never clip, stay short and end in silence', () => {
    for (const cue of CUES) {
      const sides = renderCue(cue, RATE);
      expect(Math.max(...sides.map(peakOf)), cueKey(cue)).toBeGreaterThan(0.2);
      for (const side of sides) {
        expect(peakOf(side), cueKey(cue)).toBeLessThanOrEqual(1);
        expect(side.length / RATE, cueKey(cue)).toBeLessThan(cue.moment === 'area' ? 3 : 1.2);
        expect(Math.abs(side.at(-1) ?? 1), cueKey(cue)).toBeLessThan(0.001);
      }
    }
  });

  it('repeat exactly in the same take, vary between takes and differ between damage types', () => {
    const [fire] = renderCue({ moment: 'hit', element: 'fire' }, RATE);
    expect(renderCue({ moment: 'hit', element: 'fire' }, RATE)[0]).toEqual(fire);
    expect(renderCue({ moment: 'hit', element: 'fire' }, RATE, 1)[0]).not.toEqual(fire);
    expect(renderCue({ moment: 'hit', element: 'frost' }, RATE)[0]).not.toEqual(fire);
  });

  it('make an area bigger than a blow: longer, wider and with more echo', () => {
    const energy = (side: Float32Array, from: number) => side.slice(Math.floor(from * RATE)).reduce((sum, sample) => sum + sample * sample, 0);
    const area = renderCue({ moment: 'area', element: 'fire' }, RATE);
    const hit = renderCue({ moment: 'hit', element: 'fire' }, RATE);
    expect(energy(area[0], 0.5)).toBeGreaterThan(10 * energy(hit[0], 0.5));
    expect(area[0]).not.toEqual(area[1]);
    expect(ROOM.area).toBeGreaterThan(ROOM.hit);
  });

  it('echo fades away', () => {
    for (const side of renderRoom(RATE)) {
      expect(peakOf(side.slice(0, RATE / 10))).toBeGreaterThan(50 * peakOf(side.slice(-RATE / 10)));
    }
  });
});
