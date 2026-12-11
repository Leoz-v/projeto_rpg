/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONDITION_ICONS } from './assets/condition-icons';
import { SHEET_ICONS } from './assets/sheet-icons';
import { TABLE_CONDITIONS } from './labels';
describe('licensed standalone artwork', () => {
  it('covers every supported condition and all eight spell schools', () => {
    for (const condition of [...TABLE_CONDITIONS, 'exhaustion']) {
      expect(Object.hasOwn(CONDITION_ICONS, condition)).toBe(true);
    }
    for (const school of ['abjuration','conjuration','divination','enchantment','evocation','illusion','necromancy','transmutation']) {
      expect(Object.hasOwn(SHEET_ICONS, school)).toBe(true);
    }
  });
  it('includes attribution for every vendored glyph in the npm package', () => {
    const attribution = readFileSync(new URL('../../ASSET_LICENSES.md', import.meta.url), 'utf8');
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    expect(pkg.files).toContain('ASSET_LICENSES.md');
    for (const [name, icon] of Object.entries({ ...CONDITION_ICONS, ...SHEET_ICONS })) {
      expect(icon.paths.length).toBeGreaterThan(0);
      expect(icon.sha).toMatch(/^[0-9a-f]{40}$/);
      expect(attribution).toContain('| ' + name + ' |');
      expect(attribution).toContain(icon.source);
    }
  });
});
