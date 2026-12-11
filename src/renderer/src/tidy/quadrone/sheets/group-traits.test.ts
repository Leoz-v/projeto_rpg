import { describe, expect, it } from 'vitest';
import type { TidyGroupMember } from '../host-api';
import { groupTraits, groupTraitPresentation } from './group-traits';

const member = (id: string, extra: Partial<TidyGroupMember> = {}): TidyGroupMember => ({
  id, name: id, hp: { value: 1, max: 1 }, ...extra,
});

describe('group trait aggregation', () => {
  it('deduplicates by host trait key and member identity and excludes private members', () => {
    const common = { key: 'common', label: 'Comum' };
    const group = groupTraits([
      member('a', { traits: { languages: [common, common] } }),
      member('b', { traits: { languages: [common] } }),
      member('hidden', { canObserve: false, traits: { languages: [common, { key: 'secret', label: 'Segredo' }] } }),
      member('npc', { actorType: 'npc', contributesStatistics: false, traits: { languages: [common] } }),
    ], 'languages');
    expect(group.map(t => t.key)).toEqual(['common']);
    expect(group[0]?.members.map(e => e.member.id)).toEqual(['a', 'b']);
  });
  it('selects comparable maximum and preserves member-specific zero', () => {
    const group = groupTraits([
      member('a', { speed: { value: 0, units: 'ft' } }),
      member('b', { speed: { value: 30, units: 'ft' } }),
      member('ship', { actorType: 'vehicle', speed: { value: 40, units: 'ft' } }),
    ], 'speeds')[0]!;
    expect(group.key).toBe('legacy-speed');
    expect(group.value).toBe(40);
    expect(groupTraitPresentation(group, 'a')).toMatchObject({ value: 0, emphasized: true, diminished: false });
    expect(groupTraitPresentation(group, 'absent')).toMatchObject({ value: 40, emphasized: false, diminished: true });
  });
  it('does not compare incompatible units without host normalization', () => {
    const a = member('a', { traits: { senses: [{ key: 'darkvision', label: 'Visão no Escuro', value: 60, units: 'ft' }] } });
    const b = member('b', { traits: { senses: [{ key: 'darkvision', label: 'Visão no Escuro', value: 20, units: 'm' }] } });
    expect(groupTraits([a, b], 'senses')[0]?.value).toBeUndefined();
    expect(groupTraits([a, b], 'senses')[0]?.members.length).toBe(2);
    const normalized = [
      member('a', { traits: { senses: [{ key: 'darkvision', label: 'Visão no Escuro', value: 60, units: 'ft', comparableValue: 18.288 }] } }),
      member('b', { traits: { senses: [{ key: 'darkvision', label: 'Visão no Escuro', value: 20, units: 'm', comparableValue: 20 }] } }),
    ];
    expect(groupTraits(normalized, 'senses')[0]).toMatchObject({ value: 20, units: 'm' });
  });
  it('does not merge unspecified legacy movement with explicit walking speed', () => {
    const groups = groupTraits([
      member('ship', { actorType: 'vehicle', speed: { value: 40, units: 'ft' } }),
      member('a', { traits: { speeds: [{ key: 'walk', label: 'Caminhada', value: 30, units: 'ft' }] } }),
    ], 'speeds');
    expect(groups.map(g => [g.key,g.value])).toEqual([['walk',30],['legacy-speed',40]]);
  });
  it('does not overwrite explicitly empty trait snapshots with legacy speed', () => {
    expect(groupTraits([member('a', { speed: { value: 30 }, traits: { speeds: [] } })], 'speeds')).toEqual([]);
  });
});
