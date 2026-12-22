import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CharacterHitPoints } from './components/CharacterHitPoints';
import { decideHpDraft } from './features/hp-draft';

describe('character HP editing', () => {
  const view = {
    hp: { value: 12, max: 18, temp: 4, pct: 67 },
    unlocked: false, canEdit: true, isGm: false,
    actions: { applyHpValue: async () => null, applyTempHp: async () => null, applyMaxHp: async () => null },
    setErrorBanner: () => {},
  };

  it('keeps current, maximum and temporary HP distinct in play and edit mode', () => {
    for (const unlocked of [false, true]) {
      const html = renderToStaticMarkup(createElement(CharacterHitPoints, { ctx: { ...view, unlocked } }));
      expect(html).toContain('aria-label="PV atuais: 12 de 18"');
      expect(html).toContain('aria-label="PV temporários: 4"');
      expect(html).not.toContain('Configurar pontos de vida');
    }
    const gm = renderToStaticMarkup(createElement(CharacterHitPoints, { ctx: { ...view, unlocked: true, isGm: true } }));
    expect(gm).toContain('aria-label="Configurar pontos de vida"');
    const viewer = renderToStaticMarkup(createElement(CharacterHitPoints, { ctx: { ...view, canEdit: false, unlocked: true, isGm: true } }));
    expect(viewer).toContain('aria-label="PV temporários: 4" disabled=""');
    expect(viewer).not.toContain('Configurar pontos de vida');
  });

  it('does not turn a refresh into an accidental write on blur or submit', () => {
    expect(decideHpDraft('value', 12, 7, ' 012 ')).toBe('unchanged');
    expect(decideHpDraft('temp', 4, 0, '4')).toBe('unchanged');
    expect(decideHpDraft('max', 18, 22, '18')).toBe('unchanged');
    expect(decideHpDraft('max', 18, 18, '18')).toBe('unchanged');
    expect(decideHpDraft('value', 12, 7, '7')).toBe('unchanged');
  });

  it('rejects stale absolute changes but lets signed deltas operate on the refreshed values', () => {
    expect(decideHpDraft('value', 12, 7, '15')).toBe('conflict');
    expect(decideHpDraft('temp', 4, 0, '8')).toBe('conflict');
    expect(decideHpDraft('max', 18, 22, '23')).toBe('conflict');
    expect(decideHpDraft('value', 12, 7, '+3')).toBe('submit');
    expect(decideHpDraft('temp', 4, 1, '-2')).toBe('submit');
    expect(decideHpDraft('max', 18, 22, '+3')).toBe('conflict');
    expect(decideHpDraft('value', 12, 7, '+0')).toBe('unchanged');
  });
});

it('treats signed temporary maximum as an absolute value rather than a delta', () => {
  expect(decideHpDraft('tempMax', -2, -2, '-2')).toBe('unchanged');
  expect(decideHpDraft('tempMax', 0, 3, '-2')).toBe('conflict');
  expect(decideHpDraft('tempMax', 3, 3, '0')).toBe('submit');
});
