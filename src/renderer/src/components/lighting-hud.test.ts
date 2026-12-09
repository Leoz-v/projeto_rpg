import { describe, expect, it } from 'vitest';
import { adjustLightRadii, createLatestSaveQueue } from './light-radius';
import { DEFAULT_VISION_PROFILE, SRD_LIGHT_GEAR_PRESETS, SRD_LIGHT_SPELL_PRESETS } from 'rules-engine/vision';
import { buildCustomLightInput, buildLightInputFromPreset, formatVisionSummary, pickLightHudMarker, pointLightAttachment, snapWallCoord, snapWallPoint } from './lighting-hud-helpers';

describe('lighting-hud-helpers', () => {
  it('places lights at the clicked world point with free sub-cell precision', () => {
    expect(pointLightAttachment({ x: 235, y: 781 }, 10, 10)).toEqual({ kind: 'point', x: 2.35, y: 7.81 });
    expect(pointLightAttachment({ x: 0, y: 1000 }, 10, 10)).toEqual({ kind: 'point', x: 0, y: 10 });
    expect(pointLightAttachment({ x: -1, y: 200 }, 10, 10)).toBeNull();
    expect(pointLightAttachment({ x: 200, y: 1001 }, 10, 10)).toBeNull();
    expect(pointLightAttachment({ x: NaN, y: 200 }, 10, 10)).toBeNull();
  });
  it('snaps wall coordinates to 0.5-cell increments clamped to map bounds', () => {
    expect(snapWallCoord(2.24, 10)).toBe(2);
    expect(snapWallCoord(2.26, 10)).toBe(2.5);
    expect(snapWallCoord(-1.3, 10)).toBe(0);
    expect(snapWallCoord(12.4, 10)).toBe(10);
  });

  it('supports free wall placement with magnetic snap to grid anchors and existing endpoints, plus Shift bypass', () => {
    // Free placement away from 0.5-cell grid points
    expect(snapWallPoint(2.23, 3.74, 10, 10)).toEqual({ x: 2.23, y: 3.74, snapped: 'none' });

    // Magnetic pull onto nearest corner / edge-center / tile-center when within radius
    expect(snapWallPoint(2.07, 3.46, 10, 10)).toEqual({ x: 2, y: 3.5, snapped: 'grid' });
    expect(snapWallPoint(4.53, 4.48, 10, 10)).toEqual({ x: 4.5, y: 4.5, snapped: 'grid' });

    // Existing wall endpoint magnet takes priority over grid and free coords
    const existing = [{ x1: 2.22, y1: 3.71, x2: 5.81, y2: 3.71 }];
    expect(snapWallPoint(2.3, 3.75, 10, 10, { existingWalls: existing })).toEqual({
      x: 2.22,
      y: 3.71,
      snapped: 'endpoint',
    });

    // Shift (disableMagnet) bypasses both endpoint and grid magnets
    expect(snapWallPoint(2.05, 3.48, 10, 10, { existingWalls: existing, disableMagnet: true })).toEqual({
      x: 2.05,
      y: 3.48,
      snapped: 'none',
    });

    // Clamps cleanly to map bounds
    expect(snapWallPoint(-0.4, 12.2, 10, 10, { disableMagnet: true })).toEqual({ x: 0, y: 10, snapped: 'none' });
  });

  it('builds runtime light inputs from SRD gear and spell presets with optional concentration link', () => {
    const torch = SRD_LIGHT_GEAR_PRESETS.find((p) => p.id === 'torch');
    if (!torch) throw new Error('Expected torch preset');
    const builtTorch = buildLightInputFromPreset(torch, { kind: 'token', tokenId: '00000000-0000-4000-8000-000000000011' });
    expect(builtTorch.kind).toBe('light');
    expect(builtTorch.brightFeet).toBe(20);
    expect(builtTorch.dimFeet).toBe(20);
    expect(builtTorch.flicker).toBe(true);
    expect(builtTorch.spell).toBeUndefined();

    const darkness = SRD_LIGHT_SPELL_PRESETS.find((p) => p.id === 'darkness');
    if (!darkness) throw new Error('Expected darkness preset');
    const builtDark = buildLightInputFromPreset(
      darkness,
      { kind: 'point', x: 5, y: 5 },
      { characterId: '00000000-0000-4000-8000-000000000022', spellId: 'darkness' },
    );
    expect(builtDark.kind).toBe('darkness');
    expect(builtDark.darknessFeet).toBe(15);
    expect(builtDark.spellLevel).toBe(2);
    expect(builtDark.spell).toEqual({
      characterId: '00000000-0000-4000-8000-000000000022',
      spellId: 'darkness',
    });
  });

  it('builds custom standalone point light inputs with normalized color and clamped radii', () => {
    const custom = buildCustomLightInput(
      {
        name: '  Luz Arcana  ',
        color: '#6EC6FF',
        brightFeet: 30,
        dimFeet: 15,
        flicker: true,
      },
      { kind: 'point', x: 6.5, y: 4 },
    );
    expect(custom).toMatchObject({
      name: 'Luz Arcana',
      kind: 'light',
      color: '#6ec6ff',
      brightFeet: 30,
      dimFeet: 15,
      flicker: true,
      attach: { kind: 'point', x: 6.5, y: 4 },
    });

    const fallback = buildCustomLightInput(
      { name: '   ', color: 'not-a-hex', brightFeet: -10, dimFeet: 999, flicker: false },
      { kind: 'point', x: 2, y: 2 },
    );
    expect(fallback.name).toBe('Luz');
    expect(fallback.color).toBe('#ff9442');
    expect(fallback.brightFeet).toBe(0);
    expect(fallback.dimFeet).toBe(300);
  });

  it('formats derived VisionProfile into pt-BR summaries', () => {
    expect(formatVisionSummary(DEFAULT_VISION_PROFILE)).toEqual(['Visão normal: ilimitada (na luz)']);
    expect(
      formatVisionSummary({
        normalRangeFeet: 30,
        darkvisionFeet: 60,
        magicalDarknessVisionFeet: 120,
        blindsightFeet: 10,
        tremorsenseFeet: 15,
        truesightFeet: 60,
        blinded: false,
      }),
    ).toEqual([
      'Visão normal: 30 ft',
      'Visão no Escuro: 60 ft (P&B na escuridão)',
      'Escuridão mágica: 120 ft',
      'Percepção às Cegas: 10 ft',
      'Sentido Sísmico: 15 ft',
      'Visão Verdadeira: 60 ft',
    ]);
    expect(
      formatVisionSummary({
        ...DEFAULT_VISION_PROFILE,
        blinded: true,
        blindsightFeet: 10,
      }),
    ).toEqual(['Cego (sentidos visuais desativados)', 'Percepção às Cegas: 10 ft']);
  });
});

describe('light HUD markers', () => {
  it('picks the nearest light and distinguishes runtime and baked IDs', () => {
    const a = { kind: 'runtime' as const, id: 'same', mapId: 'map' };
    const b = { kind: 'prop' as const, id: 'same', mapId: 'map' };
    const markers = [{ target: a, x: 20, y: 30 }, { target: b, x: 40, y: 30 }];
    expect(pickLightHudMarker(markers, 22, 31)).toEqual(a);
    expect(pickLightHudMarker(markers, 38, 30)).toEqual(b);
    expect(pickLightHudMarker(markers, 20, 45)).toBeNull();
    expect(pickLightHudMarker([], 20, 30)).toBeNull();
  });
});

describe('light radius controls', () => {
  const initial = { brightFeet: 20, dimFeet: 15, darknessFeet: 0 };

  it('links bright and dim distances, or edits either separately when unlinked', () => {
    expect(adjustLightRadii(initial, 'brightFeet', 35, true)).toEqual({ brightFeet: 35, dimFeet: 35, darknessFeet: 0 });
    expect(adjustLightRadii(initial, 'dimFeet', 45, true)).toEqual({ brightFeet: 45, dimFeet: 45, darknessFeet: 0 });
    expect(adjustLightRadii(initial, 'brightFeet', 35, false)).toEqual({ ...initial, brightFeet: 35 });
    expect(adjustLightRadii(initial, 'darknessFeet', 15, true)).toEqual({ ...initial, darknessFeet: 15 });
    expect(adjustLightRadii(initial, 'brightFeet', 999, true)).toEqual({ brightFeet: 300, dimFeet: 300, darknessFeet: 0 });
  });

  it('serializes rapid changes and saves the latest value even after an earlier failure', async () => {
    const queue = createLatestSaveQueue<number>();
    const sent: number[] = [];
    const results: (string | null)[] = [];
    let release: (value: string | null) => void = () => { throw new Error('not started'); };
    const first = new Promise<string | null>((resolve) => { release = resolve; });
    const save = (value: number): Promise<string | null> => {
      sent.push(value);
      return value === 10 ? first : Promise.resolve(null);
    };
    const done = (message: string | null): void => { results.push(message); };
    queue.submit(10, save, done);
    queue.submit(20, save, done);
    queue.submit(30, save, done);
    expect(sent).toEqual([10]);
    release('falha anterior');
    await first;
    await Promise.resolve();
    expect(sent).toEqual([10, 30]);
    expect(results).toEqual([null]);
  });
});
