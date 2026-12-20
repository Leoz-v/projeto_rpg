import { describe, expect, it } from 'vitest';
import { createNativeDiceLibrary, MAX_NATIVE_DESIGNS } from './design-library';

function storage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}
const draft = { name: 'Solar', dieType: 'd6' as const, style: { diceColor: '#123456', material: 'metal' as const } };

describe('local dice design library', () => {
  it('saves and equips designs across campaigns, but isolates different local players', () => {
    const store = storage();
    const one = createNativeDiceLibrary('camp', 'me', store);
    const saved = one.save(draft);
    one.equip('d6', saved.id);
    const other = createNativeDiceLibrary('other-campaign', 'me', store);
    expect(other.list()).toEqual([saved]);
    expect(other.styleFor('d6', undefined, true)).toEqual(draft.style);
    expect(other.styleFor('d6', undefined, false)).toBeUndefined();
    expect(createNativeDiceLibrary('camp', 'other', store).list()).toEqual([]);
    expect(() => { one.equip('d4', saved.id); }).toThrow('incompatível');
    expect(() => one.save({ ...saved, dieType: 'd4' })).toThrow('não pode mudar');
    one.remove(saved.id);
    expect(other.equipped('d6')).toBeUndefined();
    expect(other.theme()).toBe('celestial');
    other.setTheme();
    expect(other.styleFor('d6', undefined, true)).toBeUndefined();
  });

  it('links a campaign denomination only locally and preserves shape compatibility', async () => {
    const store = storage();
    const one = createNativeDiceLibrary('camp', 'me', store);
    const saved = one.save(draft);
    await one.linkCampaign('w', 'd6', saved.id);
    expect(one.styleFor('d6', 'w', false)).toEqual(draft.style);
    expect(one.styleFor('d4', 'w', false)).toBeUndefined();
    expect(createNativeDiceLibrary('other', 'me', store).getCampaignLink('w')).toBeUndefined();
    await expect(one.linkCampaign('w', 'd4', saved.id)).rejects.toThrow('incompatível');
    one.remove(saved.id);
    expect(one.styleFor('d6', 'w', false)).toBeUndefined();
    await one.linkCampaign('w', 'd6', null);
    expect(one.getCampaignLink('w')).toBeUndefined();
  });

  it('bounds saved designs, validates styles and handles corrupted local storage', () => {
    const store = storage();
    const lib = createNativeDiceLibrary('camp', 'me', store);
    expect(() => lib.save({ ...draft, name: '' })).toThrow();
    for (let i = 0; i < MAX_NATIVE_DESIGNS; i++) lib.save({ ...draft, name: 'Design ' + String(i) });
    expect(() => lib.save(draft)).toThrow('Limite');
    const first = lib.list()[0];
    if (!first) throw new Error('Missing design');
    expect(lib.save({ ...first, name: 'Updated' }).name).toBe('Updated');
    store.setItem('projeto-rpg:native-dice:1:library:' + JSON.stringify(['me']), '{broken');
    expect(lib.list()).toEqual([]);
  });
});
