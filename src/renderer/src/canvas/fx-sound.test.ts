import { describe, expect, it } from 'vitest';
import { cueKey, type FxCue, renderCue } from './fx-sound';

const ELEMENTS = ['steel', 'fire', 'frost', 'storm', 'sonic', 'ooze', 'holy', 'shadow', 'arcane'] as const;
const CUES: FxCue[] = [
  ...(['blade', 'point', 'club', 'arrow'] as const).flatMap((weapon) => (['swing', 'launch', 'hit'] as const).map((moment): FxCue => ({ moment, element: 'steel', weapon }))),
  ...ELEMENTS.flatMap((element) => (['swing', 'launch', 'hit', 'area'] as const).map((moment): FxCue => ({ moment, element }))),
  ...ELEMENTS.map((element): FxCue => ({ moment: 'hit', element, strong: true })),
  { moment: 'heal', element: 'holy' }, { moment: 'shield', element: 'arcane' }, { moment: 'teleport', element: 'arcane' },
];
const RATE = 8000;

describe('synthesized effect sounds', () => {
  it('are audible, never clip, stay short and end in silence', () => {
    for (const cue of CUES) {
      const samples = renderCue(cue, RATE);
      const peak = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
      expect(peak, cueKey(cue)).toBeGreaterThan(0.2);
      expect(peak, cueKey(cue)).toBeLessThanOrEqual(1);
      expect(samples.length / RATE, cueKey(cue)).toBeLessThan(1.7);
      expect(Math.abs(samples.at(-1) ?? 1), cueKey(cue)).toBeLessThan(0.001);
    }
  });

  it('repeat exactly, and differ between damage types', () => {
    const fire = renderCue({ moment: 'hit', element: 'fire' }, RATE);
    expect(renderCue({ moment: 'hit', element: 'fire' }, RATE)).toEqual(fire);
    expect(renderCue({ moment: 'hit', element: 'frost' }, RATE)).not.toEqual(fire);
  });
});
