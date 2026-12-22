import { Loader } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { loadFbx } from '../loaders/fbxLoader';
import { loadObj } from '../loaders/objLoader';

describe('model loader registration', () => {
  it('validates the OBJ and FBX parsers together without a Pixi parser identity conflict', async () => {
    const loader = new Loader();
    loader.parsers.push(loadObj, loadFbx);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      // Loader validates the registry even when there are no files to fetch.
      await loader.load([]);
      expect(warn.mock.calls.flat().join(' ')).not.toContain('parser id conflict');
    } finally {
      warn.mockRestore();
    }
  });
});
