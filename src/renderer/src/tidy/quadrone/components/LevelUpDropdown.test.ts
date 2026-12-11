import { describe, expect, it } from 'vitest';
import { classLevelOptions } from './LevelUpDropdown';

const fighter = { classId: 'fighter', level: 2 };
const eligible = { classId: 'fighter', multiclass: false, problems: [] };
const context = (level = 3, complete = true, lastClass = 'fighter') => ({
  sheet: { level, complete, levelUp: [eligible] },
  character: { steps: [{ kind: 'class_level', classId: lastClass }] },
});
const option = (ctx: Parameters<typeof classLevelOptions>[0], delta: -1 | 0 | 1) =>
  classLevelOptions(ctx, fighter).find(entry => entry.delta === delta);

describe('native adjacent class level options', () => {
  it('uses host eligibility for increase and the last build step for undo', () => {
    expect(option(context(), 1)?.disabled).toBe(false);
    expect(option(context(), -1)?.disabled).toBe(false);
    expect(option(context(), 0)?.level).toBe(2);
    expect(option(context(3, true, 'wizard'), -1)?.disabled).toBe(true);
  });
  it('never offers an increase with pending choices, a cap or absent eligibility', () => {
    expect(option(context(3, false), 1)?.disabled).toBe(true);
    expect(option(context(20), 1)?.disabled).toBe(true);
    expect(option({ sheet: { level: 3 }, character: {} }, 1)?.disabled).toBe(true);
    expect(option({ ...context(), sheet: { ...context().sheet, levelUp: [{ ...eligible, problems: ['blocked'] }] } }, 1)?.reason).toBe('blocked');
  });
  it('does not offer removal of the first character level or unknown build history', () => {
    expect(option(context(1), -1)?.disabled).toBe(true);
    expect(option({ sheet: { level: 3 }, character: {} }, -1)?.disabled).toBe(true);
  });
});
