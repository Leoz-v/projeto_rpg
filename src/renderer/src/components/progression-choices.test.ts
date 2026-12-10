import { describe, expect, it } from 'vitest';
import type { PendingChoice } from 'rules-engine';
import type { ProgressionSource } from '../../../shared/ipc';
import type { SessionCharacter } from '../../../shared/protocol';
import { bindProgressionChoices } from './progression-choices';

const source: ProgressionSource = {
  kind: 'class', id: 'fighter', name: 'Fighter', level: 1,
  advancements: [
    { id: 'initial:0', level: 1, title: 'skills', type: 'choice', choiceId: 'skills' },
    { id: 'level:1:0', level: 1, title: 'style', type: 'choice', choiceId: 'style' },
    { id: 'level:3:0', level: 3, title: 'subclass', type: 'choice', choiceId: 'subclass' },
  ],
};
const pending = (choiceId: string, id = 'fighter', stepIndex = 0): PendingChoice => ({
  stepIndex, source: { kind: 'class', id, name: id }, choiceId, count: 1,
  options: { pick: 'ability', from: ['str'] }, candidates: ['str'], repeatable: false,
});
const steps: SessionCharacter['steps'] = [
  { kind: 'class_level', classId: 'fighter', selections: [
    { source: { kind: 'class', id: 'fighter' }, choiceId: 'skills', picks: ['athletics'] },
  ] },
];

describe('progression choice binding', () => {
  it('links exact pending and recorded choices while keeping future grants read-only', () => {
    const style = pending('style');
    const future = pending('subclass');
    const nested = pending('nested');
    const result = bindProgressionChoices(source, [style, future, nested, pending('skills', 'wizard')], steps);
    expect(result.rows[0]?.recorded).toEqual({ selection: steps[0]?.selections[0], stepIndex: 0, index: 0 });
    expect(result.rows[1]?.pending).toBe(style);
    expect(result.rows[2]?.pending).toBeUndefined();
    expect(result.otherPending).toEqual([future, nested]);
  });
  it('never guesses which repeated grant or step owns a selection', () => {
    const style = pending('style');
    const repeated = { ...source, advancements: [...source.advancements, { id: 'level:2:0', level: 2, title: 'style', type: 'choice', choiceId: 'style' }] };
    expect(bindProgressionChoices(repeated, [style], []).otherPending).toEqual([style]);
    const other = pending('style', 'fighter', 1);
    const result = bindProgressionChoices(source, [style, other], []);
    expect(result.rows[1]?.pending).toBeUndefined();
    expect(result.otherPending).toEqual([style, other]);
  });
  it('does not treat a conflicting recorded and pending choice as resolved', () => {
    const skill = pending('skills');
    const result = bindProgressionChoices(source, [skill], steps);
    expect(result.rows[0]?.recorded).toBeUndefined();
    expect(result.otherPending).toEqual([skill]);
  });
});
