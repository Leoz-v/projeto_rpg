import { describe, expect, it } from 'vitest';
import { ItemSchema } from 'rules-engine/schemas';
import { inventoryRowPresentation, inventoryUses } from './inventory-row-presentation';
import type { CharacterSheetView, InventoryLine } from '../host-api';

const line: InventoryLine = { instanceId: 'copy', name: 'Item', kind: 'gear', quantity: 1, equipped: false, attuned: false, requiresAttunement: false };
const detail = (definition: unknown, extra: { variantId?: string; copyDescription?: string } = {}): CharacterSheetView['inventoryDetails'] =>
  ({ copy: { definition: ItemSchema.parse(definition), ...extra } });

describe('apresentação visível da instância no inventário', () => {
  it('agrupa consumíveis e saque usando a classificação nativa, sem perder a categoria', () => {
    expect(inventoryRowPresentation(line, detail({ id:'arrow', name:'Flecha', kind:'gear', consumable:true, consumableType:'ammo', consumableSubtype:'arrow' })))
      .toMatchObject({ group:'consumable', subtitle:'Munição · Flecha' });
    expect(inventoryRowPresentation(line, detail({ id:'gem', name:'Ágata', kind:'gear', lootType:'gem', lootSubtype:'Lapidada', rarity:'rare' })))
      .toMatchObject({ group:'loot', subtitle:'Gema · Lapidada · Raro', rarityClass:'rarity rare' });
    expect(inventoryRowPresentation(line, detail({ id:'legacy', name:'Bugiganga', kind:'gear', trinket:1 }))).toMatchObject({ group:'loot' });
  });
  it('mostra a raridade da variante e a descrição personalizada da cópia', () => {
    const metadata=detail({ id:'potion', name:'Poção', kind:'magic_item', category:'potion', consumable:true, variants:[{id:'one',name:'Maior',rarity:'very_rare'}],description:'Descrição original' },{ variantId:'one',copyDescription:'**Descrição personalizada**' });
    expect(inventoryRowPresentation({...line,kind:'magic_item'},metadata)).toMatchObject({
      group:'consumable',subtitle:'Poção · Muito raro',description:'**Descrição personalizada**',rarityClass:'rarity veryrare',
    });
  });
  it('nunca usa a definição compartilhada ou revela a classificação de uma cópia não identificada', () => {
    const metadata=detail({ id:'gem',name:'Tesouro',kind:'gear',lootType:'gem',rarity:'rare',description:'Segredo' });
    expect(inventoryRowPresentation({...line,unidentifiedDescription:'Parece uma pedra'},metadata)).toEqual({
      group:'other',icon:'other',subtitle:'Não identificado',description:'Parece uma pedra',rarityClass:'diminished',
    });
    expect(inventoryRowPresentation({...line,instanceId:'different'},metadata)).not.toHaveProperty('description');
  });
  it('distingue reservas compartilhadas e usos das atividades, sem inventar carga para pilhas', () => {
    const activityLine = {...line, quantity:12, charges:{available:2,max:5},activities:[{id:'a',name:'Ativar',quantity:0,activation:'carried' as const,uses:{available:1,max:3}}]};
    expect(inventoryUses(activityLine)).toEqual([{label:'Cargas',summary:'2/5'},{label:'Ativar',summary:'1/3'}]);
    expect(inventoryUses({...activityLine,unidentifiedDescription:'?'})).toEqual([]);
    expect(inventoryUses({...line,quantity:12})).toEqual([]);
  });
});
