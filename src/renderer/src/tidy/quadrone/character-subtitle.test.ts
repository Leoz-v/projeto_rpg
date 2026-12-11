import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CharacterSubtitle } from './components/CharacterSubtitle';

const walk = { key: 'walk', label: 'Deslocamento', value: 30, units: 'ft', stat: { total: 30, parts: [] } };
const flight = { key: 'fly', label: 'Voo', value: 60, units: 'ft' };
const swim = { key: 'swim', label: 'Natação', value: 35, units: 'ft' };
const senses = [
  { key: 'blindsight', label: 'Visão às cegas', value: 90, units: 'ft' },
  { key: 'darkvision', label: 'Visão no escuro', value: 60, units: 'ft' },
];
const render = (overrides: Partial<Parameters<typeof CharacterSubtitle>[0]> = {}) =>
  renderToStaticMarkup(createElement(CharacterSubtitle, {
    speeds: [swim, walk, flight], senses, size: 'Médio', species: 'Gnomo', alignment: 'Neutro',
    classes: [{ classId: 'druid', name: 'Druida', levels: 5, spellcasting: { ability: 'SAB', dc: 15 } }],
    basicTheme: false,
    ...overrides,
  }));

describe('character subtitle follows the pinned Quadrone movement and theme rules', () => {
  it('keeps walking first, then the largest alternate speed, and puts darkvision first', () => {
    const markup = render();
    expect(markup.indexOf('Deslocamento')).toBeLessThan(markup.indexOf('Voo'));
    expect(markup).not.toContain('Natação');
    expect(markup.indexOf('Visão no escuro')).toBeLessThan(markup.indexOf('Visão às cegas'));
    expect(markup).toContain('sense secondary-sense hide-under-600');
    expect(markup).toContain('alignment hide-under-600');
    expect(markup).toContain('SAB CD');
  });

  it('keeps responsive separators between entries, including multiclass rows', () => {
    const markup = render({
      speeds: [walk],
      classes: [{ classId: 'druid', name: 'Druida', levels: 5 }, { classId: 'fighter', name: 'Guerreiro', levels: 1 }],
    });
    expect(markup).toMatch(/class="sense main-sense hide-under-600">.*?<\/span><div class="divider-dot hide-under-600"/);
    expect(markup).toMatch(/class="alignment hide-under-700">.*?<\/span><div class="divider-dot hide-under-700"/);
    expect(markup).toMatch(/Druida.*?<\/span><div class="divider-dot" aria-hidden="true"><\/div><span class="class">.*?Guerreiro/);
    expect(markup).toMatch(/Guerreiro(?:(?!divider-dot).)*<\/div><\/div>$/);
  });

  it('hides size and alignment in Basic Theme without hiding species or class', () => {
    const markup = render({ basicTheme: true });
    expect(markup).not.toContain('Médio');
    expect(markup).not.toContain('Neutro');
    expect(markup).toContain('Gnomo');
    expect(markup).toContain('Druida');
    expect(markup).toContain('Deslocamento');
  });

  it('retains zero walking speed only when no other movement can be shown', () => {
    const zero = { ...walk, value: 0 };
    expect(render({ speeds: [zero, swim] })).not.toContain('Deslocamento');
    expect(render({ speeds: [zero] })).toContain('Deslocamento');
  });

  it('renders a live inspection trigger only for a speed with Host breakdown', () => {
    expect(render({ inspectSpeed: () => {} }).match(/<button/g)).toHaveLength(1);
    expect(render().match(/<button/g)).toBeNull();
  });
});
