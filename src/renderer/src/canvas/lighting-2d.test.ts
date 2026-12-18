import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultMapFog, defaultMapLighting, type GameMap } from '../../../shared/protocol';
import { makeToken } from '../../../shared/protocol/test-fixtures';
import { MASK_BRIGHT } from './fog-render';
import { composeSmooth2dVisionAndLight, LIGHT_TINT_LAYER_ALPHA, type VisionMaskBuffer } from './lighting-2d';

const MAP_ID = '00000000-0000-4000-8000-000000000001';
const PLAYER_ID = '00000000-0000-4000-8000-000000000010';

/** Canvas da camada de cor da luz sem desenho: o teste olha só a máscara. */
function stubTintCanvas(): HTMLCanvasElement {
  const noop = (): void => undefined;
  const ctx = new Proxy(
    {
      createRadialGradient: () => ({ addColorStop: noop }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
      }),
    },
    { get: (target, key) => (key in target ? target[key as keyof typeof target] : noop), set: () => true },
  );
  return { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
}

function dayMap(): GameMap {
  return {
    id: MAP_ID,
    name: 'Clareira',
    width: 4,
    height: 3,
    background: null,
    cellPx: null,
    scene3d: null,
    fog: defaultMapFog(4, 3),
    walls: [],
    lighting: defaultMapLighting(),
    lights: [],
    propLightOverrides: {},
    traps: [], pins: [],
  };
}

function pixel(mask: VisionMaskBuffer, px: number, py: number): number[] {
  const offset = (py * mask.width + px) * 4;
  return [...mask.data.slice(offset, offset + 4)];
}

describe('composeSmooth2dVisionAndLight', () => {
  // O cálculo da luz usa um canvas de rascunho; no Node basta um que não desenha.
  beforeEach(() => vi.stubGlobal('document', { createElement: stubTintCanvas }));
  afterEach(() => vi.unstubAllGlobals());

  it('writes full brightness with zero alpha into the raw mask buffer on a daytime map', () => {
    // Regressão: num <canvas> o RGB dos pixels com alfa 0 se perde, e o mapa ficava todo preto.
    const mask: VisionMaskBuffer = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
    const map = dayMap();
    const hero = makeToken({ mapId: MAP_ID, name: 'Hero', ownerIds: [PLAYER_ID] });

    composeSmooth2dVisionAndLight(mask, stubTintCanvas(), map, [hero], { role: 'gm', playerId: 'gm' });
    expect(mask.width).toBeGreaterThanOrEqual(map.width);
    expect(mask.data.length).toBe(mask.width * mask.height * 4);
    expect(pixel(mask, 0, 0)).toEqual([...MASK_BRIGHT]);
    expect(pixel(mask, mask.width - 1, mask.height - 1)).toEqual([...MASK_BRIGHT]);

    composeSmooth2dVisionAndLight(mask, stubTintCanvas(), map, [hero], { role: 'player', playerId: PLAYER_ID });
    expect(pixel(mask, 0, 0)).toEqual([...MASK_BRIGHT]);
  });

  it('paints visible light tints non-additively with a hard layer opacity cap', () => {
    const ops: string[] = [];
    const sourceAlphas: number[] = [];
    const stops: Array<[number, string]> = [];
    const noop = (): void => undefined;
    const tintCtx = new Proxy(
      {
        createRadialGradient: () => ({
          addColorStop: (offset: number, color: string) => {
            stops.push([offset, color]);
          },
        }),
      },
      {
        get: (target, key) => (key in target ? target[key as keyof typeof target] : noop),
        set: (_target, key, value) => {
          if (key === 'globalCompositeOperation') ops.push(String(value));
          if (key === 'globalAlpha') sourceAlphas.push(Number(value));
          return true;
        },
      },
    );
    const tintCanvas = { width: 0, height: 0, getContext: () => tintCtx } as unknown as HTMLCanvasElement;

    const map: GameMap = {
      ...dayMap(),
      lights: [
        {
          id: '00000000-0000-4000-8000-000000000099',
          name: 'Tocha',
          kind: 'light',
          enabled: true,
          brightFeet: 20,
          dimFeet: 20,
          darknessFeet: 0,
          spellLevel: null,
          angleDeg: 360,
          directionDeg: 0,
          color: '#ff9442',
          flicker: true,
          layer: 'surface',
          elevationFeet: 5,
          ownerId: PLAYER_ID,
          attach: { kind: 'point', x: 2, y: 1.5 },
        },
      ],
    };
    const mask: VisionMaskBuffer = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
    composeSmooth2dVisionAndLight(mask, tintCanvas, map, [], { role: 'gm', playerId: 'gm' });

    expect(ops).toContain('source-over');
    expect(ops).not.toContain('screen');
    expect(ops).not.toContain('lighter');
    // The sprite opacity multiplies the gradient alpha. Ensure a single light
    // retains its default intensity while allowing the full adjustable range.
    expect(LIGHT_TINT_LAYER_ALPHA).toBe(1);
    expect(stops.map(([offset]) => offset)).toEqual([0, 0.5, 0.8, 1]);
    expect(sourceAlphas).toEqual([3.1 / 100]);
    const effectiveAlphas = stops.map(([, c]) => parseInt(c.slice(7, 9), 16) / 255 * LIGHT_TINT_LAYER_ALPHA * (sourceAlphas[0] ?? 0));
    expect(effectiveAlphas[0]).toBeCloseTo(0.031, 4);
    expect(effectiveAlphas[1]).toBeCloseTo(0.018, 3);
    expect(effectiveAlphas[2]).toBeCloseTo(0.008, 3);
    expect(effectiveAlphas[3]).toBe(0);
    expect(stops.every(([, c]) => c.startsWith('#ff9442'))).toBe(true);

    // Recolor the same light: repaint its gradient but preserve perception.
    const previousMask = mask.data.slice();
    stops.length = 0;
    const recolored = { ...map, lights: map.lights.map((light) => ({ ...light, color: '#3366ff' })) };
    composeSmooth2dVisionAndLight(mask, tintCanvas, recolored, [], { role: 'gm', playerId: 'gm' });
    expect(stops).toHaveLength(4);
    expect(stops.every(([, c]) => c.startsWith('#3366ff'))).toBe(true);
    expect(mask.data).toEqual(previousMask);

    for (const strength of [0, 6, 25, 100]) {
      sourceAlphas.length = 0;
      const adjusted = { ...map, lights: map.lights.map((light) => ({ ...light, tintStrength2d: strength })) };
      composeSmooth2dVisionAndLight(mask, tintCanvas, adjusted, [], { role: 'gm', playerId: 'gm' });
      expect(sourceAlphas).toEqual([strength / 100]);
      expect(mask.data).toEqual(previousMask);
    }
  });
});
