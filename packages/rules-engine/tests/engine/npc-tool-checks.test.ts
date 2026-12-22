import { describe, expect, it } from 'vitest';
import { monsterToolBreakdown } from '../../src/engine/math';
import { CreatureSchema } from '../../src/schemas/creature';
import { loadSrdCompendium } from '../../src/srd';

const goblin = loadSrdCompendium().creatures.find(row => row.id === 'goblin_warrior');
if (!goblin) throw new Error('Missing goblin');
const tool = { id: 'thieves_tools', ability: 'dex' as const };
const trained = CreatureSchema.parse({ ...goblin, cr: 5, abilities: { ...goblin.abilities, wis: 18 }, skills: { stealth: 99 },
  toolTraining: [{ toolId: tool.id, proficiency: 1, ability: 'wis' }], skillProficiencies: { stealth: 2, arcana: 0.5 } });

describe('NPC tool check', () => {
  it('uses the chosen ability and the greater declared proficiency, not the published skill total', () => {
    expect(monsterToolBreakdown(trained, tool)).toMatchObject({ ability: 'wis', total: 7, advantage: false });
    expect(monsterToolBreakdown(trained, tool, { ability: 'dex', skill: 'stealth' })).toMatchObject({ total: 8, advantage: true, proficiency: 6 });
    expect(monsterToolBreakdown(trained, tool, { skill: 'arcana' })).toMatchObject({ total: 7, advantage: false });
    expect(monsterToolBreakdown(trained, tool, { skill: 'stealth' }, 1)).toMatchObject({ total: 8, proficiency: 4 });
    expect(monsterToolBreakdown({ ...trained, skillProficiencies: {} }, tool, { skill: 'stealth' })).toMatchObject({ total: 7, advantage: false });
  });
  it('rejects duplicate or out-of-range training', () => {
    expect(CreatureSchema.safeParse({ ...trained, toolTraining: [...(trained.toolTraining ?? []), ...(trained.toolTraining ?? [])] }).success).toBe(false);
    expect(CreatureSchema.safeParse({ ...trained, toolTraining: [{ toolId: tool.id, proficiency: 3 }] }).success).toBe(false);
  });
});
