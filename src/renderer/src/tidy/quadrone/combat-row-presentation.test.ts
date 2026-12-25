import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AttackDamageCell, attackDamageParts, SpellCastingTimeCell, SpellComponentsCell } from './components/CombatRowPresentation';
import { TidyItemRow } from './components/TidyItemTable';
import type { WeaponAttack } from './host-api';

describe('combat row presentation', () => {
  it('keeps the reaction trigger in a tooltip without putting it in the compact timing column', () => {
    const html = renderToStaticMarkup(createElement(SpellCastingTimeCell, { time: 'Reaction, which you take when hit' }));
    expect(html).toContain('tabindex="0" aria-label="Reação, which you take when hit"');
    expect(html).toContain('>Reação</span>');
    const compact = renderToStaticMarkup(createElement(SpellCastingTimeCell, { time: 'Reaction, which you take when hit', compact: true }));
    expect(compact).toContain('tabindex="0" aria-label="Reação, which you take when hit"');
    expect(compact).toContain('>R</span>');
    expect(renderToStaticMarkup(createElement(SpellCastingTimeCell, { time: 'Bonus Action', compact: true }))).toContain('>AB</span>');
    expect(renderToStaticMarkup(createElement(SpellCastingTimeCell, { time: 'Action or 8 hours' }))).toContain('>Action or 8 hours</span>');
    const imported = renderToStaticMarkup(createElement(SpellCastingTimeCell, { time: '1 reaction (when hit (by a spell), or falling)', compact: true }));
    expect(imported).toContain('aria-label="Reação (when hit (by a spell), or falling)"');
    expect(imported).toContain('>R</span>');
    expect(renderToStaticMarkup(createElement(SpellCastingTimeCell, { time: '1 bonus action', compact: true }))).toContain('>AB</span>');
    expect(renderToStaticMarkup(createElement(SpellCastingTimeCell, { time: '1 action (first) or 8 hours (second)', compact: true }))).toContain('>1 action (first) or 8 hours (second)</span>');
  });

  it('renders real Host comma-separated components, legacy compact components and spell tags', () => {
    for (const value of ['V, S, M', 'VSM']) {
      const html = renderToStaticMarkup(createElement(SpellComponentsCell, { value, concentration: true, ritual: true }));
      expect(html.match(/class="spell-component(?: |")/g)).toHaveLength(5);
      expect(html).toContain('tabindex="0" aria-label="Somático"');
      expect(html).toContain('>M</li>');
      expect(html).toContain('>C</li>');
    }
    const unknown = renderToStaticMarkup(createElement(SpellComponentsCell, { value: 'V, a special token' }));
    expect(unknown).toContain('>V, a special token</li>');
    expect(unknown).not.toContain('aria-label="Verbal"');
  });

  it('stacks at most two damage lines and provides a control for the remaining damage', () => {
    const weapon = {
      instanceId: 'blade', name: 'Blade', proficient: true, attack: { total: 4, parts: [] }, reach: 5,
      damage: { dice: '1d8', bonus: { total: -1, parts: [] }, type: 'slashing' },
      extraDamage: [{ dice: '1d6', type: 'fire' }, { dice: '1d10', type: 'force' }, { dice: '2d6', type: 'acid' }],
    } satisfies WeaponAttack;
    const parts = attackDamageParts(weapon);
    expect(parts.map(part => part.formula)).toEqual(['1d8−1', '1d6', '1d10', '2d6']);
    const html = renderToStaticMarkup(createElement(AttackDamageCell, { parts, onExpand: () => {}, onInspect: () => {} }));
    expect(html).toContain('1d8−1');
    expect(html).toContain('+1d6');
    expect(html).toContain('aria-label="Ver todos os danos: +2"');
    expect(html).not.toContain('1d10');
    expect(html).not.toContain('2d6');
  });

  it('distinguishes the icon that opens the cast form from the name that opens details', () => {
    const html = renderToStaticMarkup(createElement(TidyItemRow, {
      id: 'shield', name: 'Shield', kind: 'spell', icon: 'spell', onExpand: () => {}, expanded: false,
      onUse: () => {}, useLabel: 'Opções de conjuração: Shield', useExpanded: true, useIcon: 'fa-solid fa-wand-sparkles',
    }));
    expect(html).toContain('aria-label="Opções de conjuração: Shield" aria-expanded="true"');
    expect(html).toContain('fa-solid fa-wand-sparkles');
    expect(html).toContain('class="unbutton item-name" aria-expanded="false"');
    expect(html).toContain('class="cell-name">Shield</span>');
  });
});
