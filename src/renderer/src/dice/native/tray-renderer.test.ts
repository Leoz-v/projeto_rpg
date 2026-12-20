import { Group } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { createTrayVisualRegistry, trayCameraFrame, type TrayVisualPose } from './tray-renderer'

const origin: TrayVisualPose = {
  id: 'first', kind: 'd20', value: 18, position: [1, 2, 3], quaternion: [0, 0, 0, 1]
}

function setupRegistry() {
  const scene = new Group()
  const assets: { group: Group; dispose: () => void }[] = []
  const createAsset = vi.fn(() => {
    const asset = { group: new Group(), dispose: vi.fn() }
    assets.push(asset)
    return asset
  })
  const registry = createTrayVisualRegistry(scene, createAsset)
  return { scene, createAsset, registry, assets }
}

describe('tray visual registry', () => {
  it('reuses and updates a die by id even as its authoritative metadata and pose change', () => {
    const { createAsset, registry, scene } = setupRegistry()
    registry.render([origin])
    const instance = scene.children[0]
    expect(instance?.position.toArray()).toEqual([1, 2, 3])
    registry.render([{ ...origin, value: 20, position: [4, 0, -2], quaternion: [0, 2, 0, 0] }])
    expect(scene.children[0]).toBe(instance)
    expect(instance?.position.toArray()).toEqual([4, 0, -2])
    expect(instance?.quaternion.toArray()).toEqual([0, 1, 0, 0])
    expect(createAsset).toHaveBeenCalledTimes(1)
  })

  it('shares assets for equivalent colors and releases each only after its last die leaves', () => {
    const { createAsset, registry, scene, assets } = setupRegistry()
    const second = { ...origin, id: 'second' }
    const appearances = { first: { bodyColor: '#1122CC' }, second: { bodyColor: '#1122cc' } }
    registry.render([origin, second], appearances)
    const asset = assets[0]
    expect(scene.children).toHaveLength(2)
    expect(scene.children[0]).not.toBe(scene.children[1])
    expect(createAsset).toHaveBeenCalledTimes(1)
    registry.render([second], appearances)
    expect(asset?.dispose).not.toHaveBeenCalled()
    expect(scene.children).toHaveLength(1)
    registry.clear()
    registry.clear()
    expect(scene.children).toHaveLength(0)
    expect(asset?.dispose).toHaveBeenCalledTimes(1)
  })

  it('isolates custom label orders and shares visually identical custom label lists', () => {
    const { createAsset, registry, scene, assets } = setupRegistry()
    const standard = { ...origin, kind: 'd6' as const }
    const second = { ...standard, id: 'second' }
    const third = { ...standard, id: 'third' }
    const firstLabels = ['-1', '0', '0', '3', '4', '5']
    const offByOne = ['0', '-1', '0', '3', '4', '5']
    registry.render([standard, second, third], {
      first: { faceLabels: firstLabels },
      second: { faceLabels: offByOne },
      third: { faceLabels: [...firstLabels] }
    })
    expect(scene.children).toHaveLength(3)
    expect(createAsset).toHaveBeenCalledTimes(2)
    registry.render([standard], { first: { faceLabels: [...firstLabels] } })
    expect(assets[0]?.dispose).not.toHaveBeenCalled()
    expect(assets[1]?.dispose).toHaveBeenCalledTimes(1)
    registry.clear()
    expect(assets[0]?.dispose).toHaveBeenCalledTimes(1)
  })

  it('shares complete material recipes and releases them when texture or outline state changes', () => {
    const { createAsset, registry, assets } = setupRegistry()
    const second = { ...origin, id: 'second' }
    const finish = { material: 'wood', texture: 'paper', outlineColor: '#AB0629', edgeColor: '' } as const
    registry.render([origin, second], { first: finish, second: { ...finish, outlineColor: '#ab0629' } })
    expect(createAsset).toHaveBeenCalledTimes(1)
    registry.render([origin, second], { first: finish, second: { ...finish, texture: 'marble' } })
    expect(createAsset).toHaveBeenCalledTimes(2)
    expect(assets[0]?.dispose).not.toHaveBeenCalled()
    registry.render([second], { second: { ...finish, texture: 'marble', outlineColor: '' } })
    expect(createAsset).toHaveBeenCalledTimes(3)
    expect(assets[0]?.dispose).toHaveBeenCalledTimes(1)
    expect(assets[1]?.dispose).toHaveBeenCalledTimes(1)
    registry.clear()
    expect(assets[2]?.dispose).toHaveBeenCalledTimes(1)
  })

  it('replaces assets only when skin or shape changes and discards invalid transforms', () => {
    const { createAsset, registry, scene, assets } = setupRegistry()
    registry.render([origin])
    const first = assets[0]
    registry.render([origin], { first: { labelColor: '#44aa00' } })
    const second = assets[1]
    expect(first?.dispose).toHaveBeenCalledTimes(1)
    registry.render([{ ...origin, kind: 'd6' }], { first: { labelColor: '#44aa00' } })
    const third = assets[2]
    expect(second?.dispose).toHaveBeenCalledTimes(1)
    registry.render([{ ...origin, position: [NaN, 0, 0] }, { ...origin, id: 'empty', quaternion: [0, 0, 0, 0] }])
    expect(createAsset).toHaveBeenCalledTimes(3)
    expect(third?.dispose).toHaveBeenCalledTimes(1)
    expect(scene.children).toHaveLength(0)
  })
})

describe('tray camera bounds', () => {
  it('contains the entire 16 x 11 tray without distortion at narrow and wide viewport sizes', () => {
    for (const aspect of [0.4, 1, 16 / 9, 3]) {
      const frame = trayCameraFrame(16, 11, aspect)
      expect(frame.halfWidth / frame.halfHeight).toBeCloseTo(aspect, 12)
      expect(frame.halfWidth).toBeGreaterThan(9)
      expect(frame.halfHeight).toBeGreaterThan(6)
    }
  })

  it('handles nonfinite dimensions and scales up for a larger physics world', () => {
    expect(trayCameraFrame(16, 11, 1)).toEqual(trayCameraFrame(NaN, -1, Infinity))
    expect(trayCameraFrame(28, 20, 1).halfWidth).toBeGreaterThan(trayCameraFrame(16, 11, 1).halfWidth)
  })
})
