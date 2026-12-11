import { describe, expect, it } from 'vitest';
import { descriptionReferences } from './description-references';

const restrained = { id: 'restrained', name: 'Impedido', terms: ['Restrained'], summary: 'Deslocamento 0.' };
describe('typed inline description references', () => {
  it('preserves every character and links standalone bilingual matches only', () => {
    const text = 'Restrained, unrestrained, restrained_condition, Impedido. Dano normal.';
    const parts = descriptionReferences(text, [restrained]);
    expect(parts.map(part => part.text).join('')).toBe(text);
    expect(parts.filter(part => part.reference).map(part => part.text)).toEqual(['Restrained', 'Impedido']);
  });
  it('does not interpret Foundry UUIDs or HTML, or link terms missing from the host dictionary', () => {
    const text = '<img onerror="Restrained"> @UUID[Compendium.Rules.restrained]{Restrained}. Prone.';
    expect(descriptionReferences(text, [restrained])).toEqual([{ text }]);
    expect(descriptionReferences('Restrained', [])).toEqual([{ text: 'Restrained' }]);
  });
});
