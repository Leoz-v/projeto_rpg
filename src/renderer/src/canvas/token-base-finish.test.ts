import { describe, expect, it } from 'vitest';
import { DEFAULT_TOKEN_BASE_FINISH, TokenBaseFinishSchema, TokenLookSchema } from '../../../shared/protocol';
import { patterns } from '../dice/native/media';
import { atlasPatterns } from '../dice/native/texture-atlas';
import { BASE_FINISHES, basePattern } from './token-base-finish';
import { DEFAULT_TOKEN_LOOK } from './token-frame';

describe('token base finishes', () => {
  it('offers every named dice pattern and keeps old appearances valid', () => {
    expect(TokenLookSchema.parse(DEFAULT_TOKEN_LOOK)).toEqual(DEFAULT_TOKEN_LOOK);
    expect(DEFAULT_TOKEN_BASE_FINISH).toBe('walnut');
    expect(basePattern('walnut')).toBe('wood');
    expect(Object.keys(BASE_FINISHES)).toEqual(expect.arrayContaining(Object.keys(patterns).filter(id => id !== 'auto')));
    expect(Object.keys(BASE_FINISHES)).toContain('leather');
  });

  it('resolves each allowed finish to a bundled texture or an unrotated atlas tile', () => {
    const dir = '../../public/dice-assets/textures/';
    const pngs = import.meta.glob('../../public/dice-assets/textures/**/*.png');
    const atlases = import.meta.glob<{ frames: Record<string, { rotated: boolean }> }>(
      '../../public/dice-assets/textures/atlases/*.json', { eager: true, import: 'default' },
    );
    const atlas = atlases[dir + 'atlases/standard.json'];
    for (const id of TokenBaseFinishSchema.options) {
      const pattern = basePattern(id);
      if (atlasPatterns.has(pattern)) expect(atlas?.frames[pattern + '.webp']?.rotated, id).toBe(false);
      else expect(dir + pattern + '.png' in pngs, id).toBe(true);
    }
  });
});
