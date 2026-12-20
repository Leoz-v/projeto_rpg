import { describe, expect, it } from 'vitest'
import { makeFinishPixels, NATIVE_SURFACES, type NativeDiceMaterial, type NativeDiceTexture } from './materials'

describe('original procedural dice finishes', () => {
  it('gives the five materials distinct physical responses and local surface patterns', () => {
    const materials: NativeDiceMaterial[] = ['plastic', 'metal', 'wood', 'glass', 'stone']
    expect(NATIVE_SURFACES.metal.metalness).toBeGreaterThan(0.7)
    expect(NATIVE_SURFACES.glass.transmission).toBeGreaterThan(0.6)
    expect(NATIVE_SURFACES.stone.roughness).toBeGreaterThan(NATIVE_SURFACES.wood.roughness)
    expect(NATIVE_SURFACES.wood.roughness).toBeGreaterThan(NATIVE_SURFACES.plastic.roughness)
    const albedos = materials.map((material) => makeFinishPixels(32, '#275989', material, 'none').join(','))
    expect(new Set(albedos).size).toBe(materials.length)
  })

  it('makes deterministic, distinct, bounded texture choices without loading an asset', () => {
    const textures: NativeDiceTexture[] = ['none', 'marble', 'paper', 'cloudy']
    const finishes = textures.map((texture) => makeFinishPixels(32, '#275989', 'plastic', texture))
    expect(new Set(finishes.map((data) => data.join(','))).size).toBe(textures.length)
    for (const [index, data] of finishes.entries()) {
      const texture = textures[index]
      if (!texture) throw new Error('Missing texture fixture')
      expect(data).toEqual(makeFinishPixels(32, '#275989', 'plastic', texture))
      expect(data).toHaveLength(32 * 32 * 4)
      expect(data.every((value, i) => i % 4 !== 3 || value === 255)).toBe(true)
    }
    expect(() => makeFinishPixels(257, '#275989', 'wood', 'marble')).toThrow(RangeError)
  })
})
