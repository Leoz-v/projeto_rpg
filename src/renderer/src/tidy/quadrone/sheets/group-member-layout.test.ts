import { describe, expect, it } from 'vitest';
import type { TidyGroupMember } from '../host-api';
import { groupMemberColumns, groupMemberKind, groupMemberSections, groupMemberActionKeys, groupMemberActionWidth } from './group-member-layout';
import { visibleItemColumns } from '../components/TidyItemTable';

const member = (id: string, extra: Partial<TidyGroupMember> = {}): TidyGroupMember => ({
  id, name: id, hp: { value: 0, max: 0 }, hpKnown: false, ...extra,
});

describe('group member table layout', () => {
  it('preserves legacy classification without guessing non-character types', () => {
    expect(groupMemberKind(member('legacy'))).toBe('character');
    expect(groupMemberKind(member('unknown', { isCharacter: false }))).toBe('other');
    expect(groupMemberKind(member('vehicle', { actorType: 'vehicle' }))).toBe('vehicle');
  });
  it('groups in native order and filters by name', () => {
    const members = [member('Wolf', { actorType: 'npc' }), member('Alice'), member('Ship', { actorType: 'vehicle' }), member('Alfred')];
    expect(groupMemberSections(members).map(s => s.key)).toEqual(['character', 'npc', 'vehicle']);
    expect(groupMemberSections(members, ' AL ').map(s => s.members.map(m => m.id))).toEqual([['Alice', 'Alfred']]);
    expect(groupMemberSections(members, 'no match')).toEqual([]);
  });
  it('retains known zero values and omits unsupported or private capabilities', () => {
    const m = member('Alice', { xp: 0, speed: { value: 0 } });
    expect(groupMemberColumns('character', [m]).map(c => c.key)).toEqual(['hp', 'ac', 'speed', 'xp']);
    expect(groupMemberColumns('character', [{ ...m, canObserve: false }]).map(c => c.key)).toEqual(['hp', 'ac']);
  });
  it('uses native widths and hides lower-priority columns first', () => {
    const cols = groupMemberColumns('character', [member('Alice', { hitDice: { value: 1, max: 2 }, xp: 0, speed: { value: 30 } })]);
    expect(cols.map(c => c.widthRems)).toEqual([3.75, 3.75, 3, 3, 3.75]);
    expect(visibleItemColumns(cols, 320, 16, 0).map(c => c.key)).toEqual(['hp', 'xp']);
    expect(visibleItemColumns(cols, 800, 16, 0)).toEqual(cols);
  });

  it('uses character inspiration and vehicle threshold/crew columns only for observable supported members', () => {
    const character = member('A', { inspiration: false });
    const vehicle = member('Ship', { actorType: 'vehicle', damageThreshold: 0, crew: { value: 0, max: 5 } });
    expect(groupMemberColumns('character', [character]).map(c => c.key)).toEqual(['hp', 'ac', 'inspiration']);
    expect(groupMemberColumns('npc', [character]).map(c => c.key)).toEqual(['hp', 'ac']);
    expect(groupMemberColumns('vehicle', [vehicle]).map(c => c.key)).toEqual(['hp', 'ac', 'dt', 'crew']);
    expect(groupMemberColumns('vehicle', [{ ...vehicle, canObserve: false }]).map(c => c.key)).toEqual(['hp', 'ac']);
  });
  it('reserves native row-action widths only for authorized available actions', () => {
    const m = member('A');
    const options = { isGm: true, canRemove: true, canOpen: true, menuEnabled: true };
    expect(groupMemberActionKeys(m, options)).toEqual(['remove', 'menu']);
    expect(groupMemberActionKeys(m, { ...options, isGm: false })).toEqual(['menu']);
    expect(groupMemberActionKeys(m, { ...options, menuEnabled: false })).toEqual(['remove']);
    expect(groupMemberActionKeys({ ...m, canObserve: false }, options)).toEqual([]);
    expect(groupMemberActionKeys(m, { ...options, canRemove: false, canOpen: false })).toEqual([]);
    expect(groupMemberActionWidth([m], options)).toBe(3.1875);
    expect(groupMemberActionWidth([m], { ...options, isGm: false })).toBe(1.6875);
    expect(groupMemberActionWidth([{ ...m, canObserve: false }], options)).toBe(0);
  });
});
