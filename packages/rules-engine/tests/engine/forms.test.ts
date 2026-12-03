import { describe, expect, it } from 'vitest';
import { beastFormLimit, beastFormProblem, shapeProblem } from '../../src/engine';
import { loadSrdCompendium } from '../../src/srd';
import { derive } from './helpers';

const compendium = loadSrdCompendium();
const creature = (id: string) => {
  const c = compendium.creatures.find((x) => x.id === id);
  if (!c) throw new Error(id);
  return c;
};
const LIMITS = [
  { level: 2, maxCr: 0.25, fly: false },
  { level: 4, maxCr: 0.5, fly: false },
  { level: 8, maxCr: 1, fly: true },
];

describe('forms (note 0121)', () => {
  it('Wild Shape limits by druid level: CR 1/4 without fly, 1/2, then CR 1 with fly', () => {
    expect(beastFormLimit(LIMITS, 1)).toBeUndefined();
    expect(beastFormLimit(LIMITS, 3)).toEqual(LIMITS[0]);
    expect(beastFormLimit(LIMITS, 8)).toEqual(LIMITS[2]);
    expect(beastFormProblem(creature('wolf'), beastFormLimit(LIMITS, 2))).toBeUndefined();
    expect(beastFormProblem(creature('brown_bear'), beastFormLimit(LIMITS, 4))).toBe('Brown Bear tem Nível de Desafio acima de 1/2');
    expect(beastFormProblem(creature('owl'), beastFormLimit(LIMITS, 4))).toBe('Owl tem deslocamento de voo');
    expect(beastFormProblem(creature('owl'), beastFormLimit(LIMITS, 8))).toBeUndefined();
    expect(beastFormProblem(creature('goblin_warrior'), beastFormLimit(LIMITS, 8))).toBe('Goblin Warrior não é uma Fera');
  });

  it('Shapechange: up to the level, never a Construct or an Undead', () => {
    const limit = { excludeTypes: ['construct', 'undead'] as const, maxCr: 5 };
    expect(shapeProblem({ ...limit, excludeTypes: [...limit.excludeTypes] }, creature('troll'))).toBeUndefined();
    expect(shapeProblem({ ...limit, excludeTypes: [...limit.excludeTypes] }, creature('ghoul'))).toBe('Ghoul é de um tipo excluído');
    expect(shapeProblem({ maxCr: 2, types: ['beast'], maxSize: 'medium' }, creature('brown_bear'))).toBe('Brown Bear é grande demais');
  });

  it('the form over the sheet: physical scores, AC, speed and size from the block; melded items do not count', () => {
    const inventory = { items: [{ instanceId: 'a', itemId: 'chain_mail', quantity: 1, equipped: true, attuned: false }] };
    const base = derive({ inventory });
    const form = { creature: creature('brown_bear'), keepMental: true, keepItems: false };
    const bear = derive({ inventory, form });
    expect(base.ac.total).toBe(17);
    expect(bear.ac.total).toBe(11);
    expect(bear.abilities.str.total).toBe(17);
    expect(bear.abilities.int.total).toBe(base.abilities.int.total);
    expect(bear.speed.climb.total).toBe(30);
    expect(bear.size).toBe('large');
    expect(bear.form).toEqual({ monsterId: 'brown_bear', name: 'Brown Bear' });
    // Sem `keepMental` (Polymorph), INT, SAB e CAR também são do bloco.
    expect(derive({ inventory, form: { ...form, keepMental: false } }).abilities.int.total).toBe(2);
  });
});
