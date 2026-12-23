import { describe, expect, it } from 'vitest';
import { placeCard, visibleBox } from './placement';
import { GUIDE_AREAS, GUIDES, guidesFor } from './guides';
import { guidesDone, markGuideDone, markTutorialSeen, TUTORIAL_KEY, TUTORIAL_PLACES, tutorialSeen } from './progress';
import { topicsFor, TUTORIAL_TOPICS } from './topics';

function memory(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[TUTORIAL_KEY, initial]]);
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}

describe('tutorial progress', () => {
  it('introduces each place once', () => {
    const storage = memory();
    expect(tutorialSeen('lobby', storage)).toBe(false);
    markTutorialSeen(['lobby'], storage);
    expect(tutorialSeen('lobby', storage)).toBe(true);
    expect(tutorialSeen('gm', storage)).toBe(false);
    markTutorialSeen(TUTORIAL_PLACES, storage);
    expect(TUTORIAL_PLACES.every((place) => tutorialSeen(place, storage))).toBe(true);
  });

  it('survives damaged data and never nags without storage', () => {
    expect(tutorialSeen('gm', memory('{oops'))).toBe(false);
    expect(tutorialSeen('gm', memory('{"gm":true}'))).toBe(false);
    expect(tutorialSeen('gm', null)).toBe(true);
  });
});

describe('tutorial topics', () => {
  it('has unique ids, and steps in every topic of every place', () => {
    expect(new Set(TUTORIAL_TOPICS.map((t) => t.id)).size).toBe(TUTORIAL_TOPICS.length);
    for (const place of TUTORIAL_PLACES) expect(topicsFor(place).length).toBeGreaterThan(1);
    for (const topic of TUTORIAL_TOPICS) expect(topic.steps.length, topic.id).toBeGreaterThan(0);
  });

  it('never sends a player to a GM panel', () => {
    const gmTools = ['maps', 'tokens', 'encounters', 'journey'];
    const tools = topicsFor('player').flatMap((t) => t.steps.map((s) => s.needs?.tool));
    expect(tools.filter((tool) => tool !== undefined && gmTools.includes(tool))).toEqual([]);
  });
});

describe('advanced guides', () => {
  it('exist for every place, in a known area, with ids of their own', () => {
    const ids = [...GUIDES, ...TUTORIAL_TOPICS].map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const place of TUTORIAL_PLACES) expect(guidesFor(place).length, place).toBeGreaterThan(0);
    for (const area of GUIDE_AREAS) expect(GUIDES.some((guide) => guide.area === area), area).toBe(true);
  });

  it('never send a player to a GM tool or a GM-only section', () => {
    const needs = guidesFor('player').flatMap((guide) => guide.steps.map((step) => step.needs ?? {}));
    expect(needs.filter((need) => need.section !== undefined || ['maps', 'tokens', 'encounters', 'journey'].includes(need.tool ?? ''))).toEqual([]);
  });

  it('stay short enough for the card', () => {
    for (const step of [...GUIDES, ...TUTORIAL_TOPICS].flatMap((t) => t.steps)) {
      expect(step.text.length, step.title).toBeLessThan(330);
      expect(step.tips?.length ?? 0, step.title).toBeLessThanOrEqual(5);
    }
  });

  it('remember the ones already read, apart from the tour', () => {
    const storage = memory();
    markGuideDone('guide-walls', storage);
    markGuideDone('guide-walls', storage);
    expect(guidesDone(storage)).toEqual(['guide-walls']);
    expect(tutorialSeen('gm', storage)).toBe(false);
    expect(guidesDone(null)).toEqual([]);
  });
});

describe('tutorial card placement', () => {
  const card = { width: 360, height: 220 };
  const view = { width: 1280, height: 720 };
  const cases = {
    header: { left: 400, top: 10, width: 300, height: 40 },
    drawer: { left: 0, top: 60, width: 264, height: 660 },
    feed: { left: 940, top: 60, width: 340, height: 660 },
    footer: { left: 500, top: 660, width: 200, height: 50 },
    map: { left: 264, top: 60, width: 676, height: 660 },
    corner: { left: 1230, top: 10, width: 40, height: 40 },
  };

  it.each(Object.entries(cases))('keeps the card on screen, clear of the %s when it fits', (name, target) => {
    const at = placeCard(target, card, view);
    expect(at.left).toBeGreaterThanOrEqual(0);
    expect(at.top).toBeGreaterThanOrEqual(0);
    expect(at.left + card.width).toBeLessThanOrEqual(view.width);
    expect(at.top + card.height).toBeLessThanOrEqual(view.height);
    const overlap = visibleBox({ ...at, ...card }, [target]);
    // Só o mapa, com painéis dos dois lados, pode ficar atrás do cartão.
    if (name !== 'map') expect(overlap.width * overlap.height).toBe(0);
  });

  it('centers the card without a target', () => {
    expect(placeCard(null, card, view)).toEqual({ left: 460, top: 250 });
  });
});
