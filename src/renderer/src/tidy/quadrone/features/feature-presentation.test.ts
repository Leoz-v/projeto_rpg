import { describe, expect, it } from 'vitest';
import { featureCategory, featureActivityRows, featureColumnCells, isWildShapeFeature, hasUniqueActivityOwner, activitiesForFeature, mayOpenFeatureActivity, progressionForFeatureSection } from './feature-presentation';

describe('native feature presentation', () => {
  const sheet = { classes: [{ classId: 'fighter', subclassId: 'champion', level: 3 }], speciesId: 'human', backgroundId: 'guard' };
  it('uses explicit source categories or unique progression identity', () => {
    expect(featureCategory({ id: 'fighter', name: 'Fighter' }, sheet)).toBe('class');
    expect(featureCategory({ id: 'champion', name: 'Champion' }, sheet)).toBe('subclass');
    expect(featureCategory({ id: 'fighter', name: 'Other', kind: 'feat' }, sheet)).toBe('feat');
    expect(featureCategory({ id: 'human', name: 'Other', kind: 'item' }, sheet)).toBe('other');
    expect(featureCategory({ id: 'human', name: 'Human' }, {...sheet, backgroundId: 'human'})).toBe('other');
  });
  it('routes only unambiguous native progression sections', () => {
    const source = { id: 'fighter', name: 'Fighter', kind: 'class' };
    const section = { key: 'feature:fighter', rows: [{ source }] };
    const progression = { ...source, kind: 'class' as const, level: 3, advancements: [] };
    expect(progressionForFeatureSection(section, [progression])).toEqual({ kind: 'class', id: 'fighter' });
    expect(progressionForFeatureSection({...section, key: 'custom:feature:other'}, [progression])).toBeUndefined();
    expect(progressionForFeatureSection(section, [progression, progression])).toBeUndefined();
    expect(progressionForFeatureSection(section, [])).toBeUndefined();
  });
  it('shows explicit resource balances and costs without assigning them by feature name', () => {
    const source = { id: 'fighter', name: 'Fighter', kind: 'class' };
    const use = { id: 'surge', name: 'Action Surge', source, action: 'Ação', cost: { resourceId: 'surges', amount: 1 } };
    const resources = [{ id: 'surges', name: 'Surges', max: 2 }];
    expect(featureActivityRows([use], resources, { surges: 2 })).toMatchObject([{ id: 'surge', activation: 'Ação', balance: '0/2', costLabel: '1 · Surges' }]);
    expect(featureActivityRows([use], resources, { surges: 3 })[0]?.balance).toBe('0/2');
    expect(featureActivityRows([use], [...resources, ...resources], {})[0]?.balance).toBeUndefined();
    expect(featureActivityRows([use, use], resources, {})).toEqual([]);
    expect(featureActivityRows([{ ...use, cost: undefined }], resources, {})[0]?.balance).toBeUndefined();
    expect(featureActivityRows(undefined, resources, {})).toEqual([]);
  });
});

it('uses exact feature origin and excludes attack triggers and unavailable rest actions', () => {
  const source = { id: 'circle_of_the_land', name: 'Circle of the Land', kind: 'subclass' };
  const rows = featureActivityRows([
    { id: 'aid', name: 'Aid', source, originFeatureId: 'lands_aid' },
    { id: 'reaction', name: 'Aid', source, originFeatureId: 'lands_aid', onHit: {} },
    { id: 'rest', name: 'Aid', source, originFeatureId: 'lands_aid', during: 'short_rest' },
    { id: 'unowned', name: 'Aid', source },
    { id: 'wrong_source', name: 'Aid', source: { ...source, kind: 'feat' }, originFeatureId: 'lands_aid' },
  ], [], {});
  const scoped = activitiesForFeature(rows, source, 'lands_aid');
  expect(scoped.filter(row => mayOpenFeatureActivity(row, false)).map(row => row.id)).toEqual(['aid']);
  expect(scoped.filter(row => mayOpenFeatureActivity(row, true)).map(row => row.id)).toEqual(['aid','rest']);
});

describe('Features row metadata', () => {
  const source = { id:'druid', name:'Druid', kind:'class' };
  const resources = [
    { id:'wild_shape', name:'Wild Shape', max:2, recharge:'short_rest_one' },
    { id:'recovery', name:'Recovery', max:1, recharge:'long_rest' },
  ];
  const activity = { id:'radiance', originFeatureId:'radiance', name:'Radiance', action:'Ação de Magia', source,
    cost:{ resourceId:'wild_shape', amount:1 } };

  it('keeps the same live balance and actual recovery policy on native and linked rows', () => {
    const spent = { wild_shape: 1 };
    const rows = featureActivityRows([activity], resources, spent);
    expect(featureColumnCells('uses', rows, false, resources, spent)[0]).toMatchObject({label:'1/2', title:expect.stringContaining('Wild Shape')});
    expect(featureColumnCells('uses', [], isWildShapeFeature(source, 'wild_shape'), resources, spent)[0]?.label).toBe('1/2');
    expect(featureColumnCells('recovery', rows, false, resources, spent)[0]?.label).toBe('DC +1');
    expect(featureColumnCells('time', rows, false, resources, spent)[0]?.label).toBe('A');
    expect(featureColumnCells('time', [], true, resources, spent)).toEqual([]);
    expect(isWildShapeFeature({...source, kind:'feat'}, 'wild_shape')).toBe(false);
  });

  it('keeps differing activities separate, marks fallback costs, and does not infer recovery from timing', () => {
    const rows = featureActivityRows([activity, {
      ...activity, id:'rest', name:'Rest activity', action:undefined, during:'short_rest',
      cost:{ resourceId:'recovery', amount:1, fallback:{ resourceId:'wild_shape', amount:1 } },
    }, {
      ...activity, id:'slot', name:'Slot activity', action:'Ação Bônus',
      cost:undefined, slotCost:{minLevel:1,maxLevel:9},
    }], resources, {});
    expect(featureColumnCells('time', rows, false, resources, {}).map(x=>x.label)).toEqual(['A','Especial','AB']);
    expect(featureColumnCells('recovery', rows, false, resources, {}).map(x=>x.label)).toEqual(['DC +1','DL','—']);
    expect(featureColumnCells('uses', rows, false, resources, {}).map(x=>x.label)).toEqual(['2/2','1/1*','—']);
    expect(featureColumnCells('uses', rows, false, resources, {})[1]?.title).toContain('1 · Recovery / 1 · Wild Shape');
    expect(featureColumnCells('uses', [], false, resources, {})).toEqual([]);
  });

  it('only removes the separate activity row when exactly one feature owns it', () => {
    const row = featureActivityRows([activity], resources, {})[0]!;
    const entry = { source, feature:{ id:'radiance', name:'Radiance', description:'' } };
    expect(hasUniqueActivityOwner(row,[entry])).toBe(true);
    expect(hasUniqueActivityOwner(row,[entry,entry])).toBe(false);
    expect(hasUniqueActivityOwner({...row,originFeatureId:undefined},[entry])).toBe(false);
    expect(hasUniqueActivityOwner({...row,source:{...source,kind:'feat'}},[entry])).toBe(false);
  });
});
