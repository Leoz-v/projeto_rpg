import { describe, expect, it } from 'vitest';
import { MAP_SIZE_PRESETS, parseMapDocument } from '../../map/mapDocument';
import { TERRAIN_MATERIALS } from '../../terrain/materials';
import { LIQUID_PRESETS } from '../../terrain/liquidSurface';
import { overlayShapeLabel, FIRST_CLIPPED_SHAPE_ID, LAST_CLIPPED_SHAPE_ID } from '../../terrain/tileSurface';
import { BUNDLED_MODEL_LABELS } from '../bundledModelLabels';
import { formatEditorNumber } from '../editorLocale';

describe('localização do editor 3D', () => {
  it('covers every original bundled model without changing catalog metadata', () => {
    const metadata = import.meta.glob<{ key: string; displayName: string }>('../../../../../../resources/3d-assets/**/*.model.json', { eager: true, import: 'default' });
    const entries = Object.values(metadata);
    expect(entries.length).toBeGreaterThan(0);
    expect(Object.keys(BUNDLED_MODEL_LABELS).sort()).toEqual(entries.map(entry => entry.key).sort());
    for (const entry of entries) {
      expect(BUNDLED_MODEL_LABELS[entry.key]?.[0]).toBe(entry.displayName);
      expect(BUNDLED_MODEL_LABELS[entry.key]?.[1]).not.toBe(entry.displayName);
      expect(BUNDLED_MODEL_LABELS[entry.key]?.[1]).toBeTruthy();
    }
  });

  it('localizes presets, materials, shape names and numbers without changing IDs', () => {
    expect(MAP_SIZE_PRESETS[0]).toMatchObject({ id: 'skirmish', label: 'Escaramuça', width: 16, length: 16 });
    expect(TERRAIN_MATERIALS.find(material => material.id === 1)).toMatchObject({ key: 'terrain.meadow_grass', name: 'Grama de prado' });
    expect(LIQUID_PRESETS.find(preset => preset.id === 'clear_water')).toMatchObject({ name: 'Água cristalina' });
    expect(overlayShapeLabel(4)).toBe('Canto pequeno');
    for (let id = FIRST_CLIPPED_SHAPE_ID; id <= LAST_CLIPPED_SHAPE_ID; id += 1) expect(overlayShapeLabel(id)).toContain('Recorte de quadrantes');
    expect(formatEditorNumber(1.25, 2)).toBe('1,25');
    expect(formatEditorNumber(-2.5, 1)).toBe('-2,5');
    expect(() => parseMapDocument(null)).toThrow('O arquivo do mapa deve conter um objeto JSON.');
    expect(() => parseMapDocument({})).toThrow('O arquivo do mapa não contém os dados do terreno.');
  });
});
