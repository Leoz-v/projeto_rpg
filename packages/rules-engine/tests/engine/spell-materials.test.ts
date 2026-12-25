import { describe, expect, it } from 'vitest';
import { ItemSchema, InventorySchema, SpellSchema } from '../../src/schemas';
import { consumeSpellMaterials, planSpellMaterials, spellMaterialDefinitionProblem } from '../../src/engine/spell-materials';

const gem = ItemSchema.parse({ id: 'test_gem', name: 'Gema', kind: 'gear', cost: { amount: 50, coin: 'gp' }, activation: 'carried' });
const dust = ItemSchema.parse({ id: 'test_dust', name: 'Pó', kind: 'gear', cost: { amount: 20, coin: 'gp' }, perPurchase: 10, activation: 'carried' });
const lookup = (id: string) => [gem, dust].find(item => item.id === id);
const inventory = InventorySchema.parse({ currency: { gp: 123 }, items: [
  { itemId: gem.id, instanceId: 'gem', quantity: 1, equipped: true },
  { itemId: dust.id, instanceId: 'dust-a', quantity: 3 },
  { itemId: dust.id, instanceId: 'dust-b', quantity: 3 },
  { itemId: dust.id, instanceId: 'hidden', quantity: 5, identification: { identified: false, name: 'Pó desconhecido', description: '' } },
] });
const reusable = { itemId: gem.id, quantity: 1, costGp: 50, consumed: false };
const expendable = { itemId: dust.id, quantity: 4, costGp: 8, consumed: true };
describe('suprimentos de magia', () => {
  it('confere o lote real, preserva a gema reutilizável e consome de duas pilhas, sem moedas', () => {
    const plan = planSpellMaterials([reusable, expendable], inventory, lookup);
    expect(plan.problem).toBeUndefined();
    expect(plan.statuses.map(row => row.available)).toEqual([1, 6]);
    const after = consumeSpellMaterials(inventory, plan);
    expect(after.items.map(row => [row.instanceId, row.quantity])).toEqual([['gem', 1], ['dust-b', 2], ['hidden', 5]]);
    expect(after.currency).toEqual(inventory.currency);
    expect(inventory.items).toHaveLength(4);
  });
  it('não consome parcialmente, não usa a cópia desconhecida e não substitui material com moedas', () => {
    const plan = planSpellMaterials([reusable, { ...expendable, quantity: 7 }], inventory, lookup);
    expect(plan.problem).toContain('disponível 6');
    expect(() => consumeSpellMaterials(inventory, plan)).toThrow();
    expect(spellMaterialDefinitionProblem({ ...expendable, costGp: 9 }, dust)).toContain('Valor insuficiente');
    expect(planSpellMaterials([{ ...reusable, consumed: true }], inventory, lookup).problem).toBeDefined();
  });
  it('só aceita declarações únicas com componente material', () => {
    const base = { id: 'test_spell', name: 'Magia', level: 0, school: 'abjuration', castingTime: 'Action', range: 'Self', duration: 'Instantaneous', description: 'Teste', components: { verbal: true, somatic: false } };
    expect(SpellSchema.safeParse({ ...base, materialRequirements: [reusable] }).success).toBe(false);
    expect(SpellSchema.safeParse({ ...base, components: { ...base.components, material: 'Gema' }, materialRequirements: [reusable, reusable] }).success).toBe(false);
    expect(SpellSchema.safeParse({ ...base, components: { ...base.components, material: 'Gema' }, materialRequirements: [reusable] }).success).toBe(true);
  });
});
