/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const css = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
describe('Standalone Quadrone visual foundations', () => {
  it('bundles the licensed condensed title font and uses the title token', () => {
    expect(existsSync(new URL('../../public/fonts/girassol/Girassol-Regular.ttf', import.meta.url))).toBe(true);
    expect(css('../../public/fonts/girassol/OFL.txt')).toContain('SIL OPEN FONT LICENSE');
    expect(css('../css/sheets/typography.css')).toContain("font-family: 'Girassol'");
    expect(css('../css/foundry-bridge.css')).toContain("'Modesto Condensed', 'Girassol'");
    expect(css('../css/foundry-bridge.css')).not.toContain('scaleX(.83)');
  });
  it('isolates host skill lists and cards without resetting embedded panels', () => {
    const isolation = css('../css/host-isolation.css');
    expect(isolation).toContain('.sidebar ul.use-ability-list:where(:not(.tidy5e-embedded-panel *))');
    expect(isolation).toContain('.sidebar .card:where(:not(.tidy5e-embedded-panel *))');
  });
});
