export type NativeDiceMaterial = 'plastic' | 'metal' | 'wood' | 'glass' | 'stone'
export type NativeDiceTexture = 'none' | 'marble' | 'paper' | 'cloudy'

interface Surface {
  readonly roughness: number
  readonly metalness: number
  readonly clearcoat: number
  readonly clearcoatRoughness: number
  readonly transmission: number
  readonly thickness: number
  readonly ior: number
}

export const NATIVE_SURFACES = {
  plastic: { roughness: 0.38, metalness: 0, clearcoat: 0.43, clearcoatRoughness: 0.34, transmission: 0, thickness: 0, ior: 1.46 },
  metal: { roughness: 0.27, metalness: 0.79, clearcoat: 0.36, clearcoatRoughness: 0.22, transmission: 0, thickness: 0, ior: 1.5 },
  wood: { roughness: 0.73, metalness: 0, clearcoat: 0.09, clearcoatRoughness: 0.54, transmission: 0, thickness: 0, ior: 1.46 },
  glass: { roughness: 0.16, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.14, transmission: 0.7, thickness: 0.64, ior: 1.48 },
  stone: { roughness: 0.92, metalness: 0, clearcoat: 0, clearcoatRoughness: 0.88, transmission: 0, thickness: 0, ior: 1.55 }
} as const satisfies Record<NativeDiceMaterial, Surface>

function grain(x: number, y: number): number {
  const m = Math.imul(x + 1, 1597334677) ^ Math.imul(y + 3, 3812015801)
  return ((Math.imul(m ^ (m >>> 16), 0x45d9f3b) >>> 8) & 255) / 255 - 0.5
}

function materialVariation(material: NativeDiceMaterial, x: number, y: number, fine: number): number {
  switch (material) {
    case 'metal':
      // The fine streaks reinforce the broader specular lobe on the brushed surface.
      return Math.sin(180 * y + 0.7 * Math.sin(15 * x)) * 0.038 + fine * 0.036
    case 'wood': {
      const rings = Math.sin(74 * y + 4 * Math.sin(8 * x) + 0.8 * Math.sin(34 * y + 2 * x))
      return (rings < 0 ? rings * rings * -0.24 : rings * 0.12) + fine * 0.075
    }
    case 'stone':
      return 0.09 * Math.sin(31 * x + 1.4 * Math.sin(23 * y)) * Math.cos(27 * y) +
        (fine > 0.34 ? 0.18 : fine < -0.42 ? -0.27 : fine * 0.16)
    case 'glass':
      return 0.04 * Math.sin(12 * (x + y)) + 0.05 * (1 - y)
    case 'plastic':
      return 0
  }
}

function textureVariation(texture: NativeDiceTexture, x: number, y: number, fine: number): number {
  switch (texture) {
    case 'none':
      return 0
    case 'marble': {
      const flow = Math.sin(19 * (x + 0.58 * y) + 2.6 * Math.sin(9 * y) + 0.8 * Math.cos(37 * x + 21 * y))
      const vein = Math.max(0, 1 - 4.8 * Math.abs(flow))
      return 0.25 * vein - 0.12 * flow + fine * 0.026
    }
    case 'paper':
      return fine * 0.21 + 0.026 * Math.sin(123 * (x + 0.69 * y)) * Math.cos(139 * y)
    case 'cloudy': {
      const warp = Math.sin(11 * x + Math.cos(8 * y)) + Math.cos(12 * y + 2 * x)
      return 0.16 * Math.sin(8 * x - 9 * y + warp) + 0.08 * Math.sin(19 * x + 10 * y - warp * 1.4)
    }
  }
}

function channel(value: number, variation: number): number {
  return variation < 0 ? value * (1 + variation) : value + (255 - value) * variation
}

/** Small, local procedural albedo. No random state, decoded assets or external images. */
export function makeFinishPixels(size: number, color: string, material: NativeDiceMaterial, texture: NativeDiceTexture): Uint8ClampedArray {
  if (!Number.isInteger(size) || size < 1 || size > 256) throw new RangeError('Invalid dice finish texture dimensions')
  const packed = /^#[0-9a-f]{6}$/iu.test(color) ? Number.parseInt(color.slice(1), 16) : 0x214677
  const r = (packed >>> 16) & 255
  const g = (packed >>> 8) & 255
  const b = packed & 255
  const pixels = new Uint8ClampedArray(size * size * 4)
  for (let row = 0; row < size; row++) {
    const y = (row + 0.5) / size
    for (let col = 0; col < size; col++) {
      const x = (col + 0.5) / size
      const fine = grain(col, row)
      const v = 0.105 - (x + y) * 0.11 + materialVariation(material, x, y, fine) + textureVariation(texture, x, y, fine)
      const i = (row * size + col) * 4
      pixels[i] = channel(r, v)
      pixels[i + 1] = channel(g, v)
      pixels[i + 2] = channel(b, v)
      pixels[i + 3] = 255
    }
  }
  return pixels
}
