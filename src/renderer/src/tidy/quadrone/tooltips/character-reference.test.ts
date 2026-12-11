import { describe, expect, it } from 'vitest';
import { skillReference, toolReference } from './character-reference';
import type { TidySkillEntry } from '../types';

describe('character reference tooltip data', () => {
  it('uses the projected skill and passive breakdown, not a reconstructed score', () => {
    const skill: TidySkillEntry = { key: 'perception', label: 'Percepção', ability: 'wis', abilityAbbr: 'SAB', proficiency: 'proficient', modifier: { sign: '+', value: '5' }, passive: 17, stat: { total: 5, parts: [{ label: 'Host bonus', value: 5 }] } };
    const reference = skillReference(skill, { total: 17, parts: [{ label: 'Host passive adjustment', value: 2 }] });
    expect(reference).toContain('Passiva: 17');
    expect(reference).toContain('Host passive adjustment: +2');
    expect(reference).toContain('Host bonus: +5');
  });

  it('uses only the matching tool definition and leaves missing rules unknown', () => {
    const tool = { id: 'kit', level: 'expertise' } as const;
    const inventory = {
      other: { definition: { id: 'other', kind: 'tool', utilize: 'wrong' } },
      kit: { definition: { id: 'kit', kind: 'tool', ability: 'int', utilize: 'Host use', craft: ['Host item'] } },
    };
    expect(toolReference(tool, inventory)).toContain('Host use');
    expect(toolReference(tool, inventory)).toContain('Host item');
    expect(toolReference(tool, inventory)).not.toContain('wrong');
    expect(toolReference(tool, undefined)).toContain('não disponibilizada pelo Host');
  });
});
