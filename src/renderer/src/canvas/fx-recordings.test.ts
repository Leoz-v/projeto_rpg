import { describe, expect, it } from 'vitest';
import { recordingOf } from './fx-recordings';
import { layersOf } from './fx-sound';

describe('recorded effect sounds', () => {
  it('cover the chosen sounds and leave the others synthesized', () => {
    expect(recordingOf({ moment: 'area', element: 'frost' })?.parts.length).toBeGreaterThan(3);
    expect(recordingOf({ moment: 'hit', element: 'steel', weapon: 'blade' })).toBeDefined();
    expect(recordingOf({ moment: 'heal', element: 'holy' })).toBeDefined();
    for (const cue of [{ moment: 'hit', element: 'holy' }, { moment: 'hit', element: 'steel' }, { moment: 'launch', element: 'fire' }] as const) {
      expect(recordingOf(cue)).toBeUndefined();
      expect(layersOf(cue).length).toBeGreaterThan(0);
    }
  });

  it('add weight to a critical hit', () => {
    const plain = recordingOf({ moment: 'hit', element: 'fire' });
    const strong = recordingOf({ moment: 'hit', element: 'fire', strong: true });
    expect(strong?.parts.length).toBe((plain?.parts.length ?? 0) + 1);
  });
});
