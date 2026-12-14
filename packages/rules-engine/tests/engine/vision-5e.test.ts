import { describe, expect, it } from 'vitest';
import {
  buildObserverVisionActor,
  defaultHearingRangeFeet,
  DEFAULT_VISION_PROFILE,
  deriveActorVision5eExtras,
  DETECTION_LEVELS,
  enrichVisionProfile,
  extractRangeFeetFromDescription,
  getSelectableVisionModes,
  resolveActiveVisionMode,
  resolveObserverTokenIdsWithSpectator,
  testTargetDetection,
  type ObserverVisionActor,
  type PointDetectionContext,
  type TargetVisionActor,
  type VisionStatus,
} from '../../src/engine/vision';

function makeCtx(overrides: Partial<PointDetectionContext> = {}): PointDetectionContext {
  return {
    distanceFeet: 15,
    light: 'bright',
    darknessPriority: 0,
    illuminated: true,
    hasSightLos: true,
    hasSoundLos: true,
    withinAngle: true,
    ...overrides,
  };
}

function makeObserver(
  modes: ObserverVisionActor['detectionModes'],
  statuses: VisionStatus[] = [],
  extras: Partial<ObserverVisionActor> = {},
): ObserverVisionActor {
  return {
    id: 'obs-1',
    detectionModes: modes,
    statuses: new Set(statuses),
    activeVisionMode: 'darkvision',
    activeDetectionMode: 'basicSight',
    unconstrainedRadiusFeet: 0,
    ...extras,
  };
}

function makeTarget(
  statuses: VisionStatus[] = [],
  extras: Partial<TargetVisionActor> = {},
): TargetVisionActor {
  return {
    id: 'tgt-1',
    statuses: new Set(statuses),
    creatureType: 'humanoid',
    ...extras,
  };
}

describe('vision-5e core detection modes (1-to-1)', () => {
  it('Light Perception detects illuminated or burning targets, blocked by invisibility/darkness/blinded', () => {
    const obs = makeObserver({ lightPerception: Infinity });
    expect(testTargetDetection([{ actor: obs, ctx: makeCtx({ illuminated: true }) }], makeTarget()).level).toBe(
      DETECTION_LEVELS.PRECISE,
    );
    expect(testTargetDetection([{ actor: obs, ctx: makeCtx({ illuminated: false, light: 'darkness' }) }], makeTarget()).visible).toBe(false);
    // Burning target is detected in darkness by Light Perception
    const burning = testTargetDetection(
      [{ actor: obs, ctx: makeCtx({ illuminated: false, light: 'darkness' }) }],
      makeTarget(['burning']),
    );
    expect(burning.level).toBe(DETECTION_LEVELS.PRECISE);
    expect(burning.filters).toContain('outline');
    // Invisible target cannot be detected by Light Perception
    expect(testTargetDetection([{ actor: obs, ctx: makeCtx() }], makeTarget(['invisible'])).visible).toBe(false);
    // Blinded observer cannot use Light Perception
    const blindedObs = makeObserver({ lightPerception: Infinity }, ['blinded']);
    expect(testTargetDetection([{ actor: blindedObs, ctx: makeCtx() }], makeTarget()).visible).toBe(false);
  });

  it('Darkvision sees in darkness, is blocked by Umbral Sight and magical darkness unless NPC Devil\'s Sight', () => {
    const obs = makeObserver({ basicSight: 60 });
    expect(testTargetDetection([{ actor: obs, ctx: makeCtx({ illuminated: false, light: 'darkness' }) }], makeTarget()).level).toBe(
      DETECTION_LEVELS.PRECISE,
    );
    // Umbral Sight (Gloom Stalker) hides from Darkvision
    expect(
      testTargetDetection([{ actor: obs, ctx: makeCtx({ illuminated: false, light: 'darkness' }) }], makeTarget(['umbralSight'])).visible,
    ).toBe(false);
    // Blocked by magical darkness (priority 50)
    expect(
      testTargetDetection(
        [{ actor: obs, ctx: makeCtx({ illuminated: false, light: 'magical_darkness', darknessPriority: 50 }) }],
        makeTarget(),
      ).visible,
    ).toBe(false);
    // NPC with Devil's Sight trait sees through magical darkness priority < 100
    const devilObs = makeObserver({ basicSight: 120 }, ['devilsSight']);
    expect(
      testTargetDetection(
        [{ actor: devilObs, ctx: makeCtx({ illuminated: false, light: 'magical_darkness', darknessPriority: 50 }) }],
        makeTarget(),
      ).level,
    ).toBe(DETECTION_LEVELS.PRECISE);
  });

  it("Devil's Sight and Truesight pierce magical darkness; Truesight sees invisible & ethereal", () => {
    const warlock = makeObserver({ devilsSight: 120 }, [], {
      activeVisionMode: 'devilsSight',
      activeDetectionMode: 'devilsSight',
    });
    expect(
      testTargetDetection(
        [{ actor: warlock, ctx: makeCtx({ illuminated: false, light: 'magical_darkness', darknessPriority: 50 }) }],
        makeTarget(),
      ).level,
    ).toBe(DETECTION_LEVELS.PRECISE);
    expect(testTargetDetection([{ actor: warlock, ctx: makeCtx() }], makeTarget(['invisible'])).visible).toBe(false);

    const trueObs = makeObserver({ seeAll: 120 }, [], { activeVisionMode: 'truesight', activeDetectionMode: 'seeAll' });
    expect(
      testTargetDetection(
        [{ actor: trueObs, ctx: makeCtx({ illuminated: false, light: 'magical_darkness', darknessPriority: 50 }) }],
        makeTarget(['invisible', 'ethereal']),
      ).level,
    ).toBe(DETECTION_LEVELS.PRECISE);
    // Heavy darkness priority >= 100 still blocks Truesight
    expect(
      testTargetDetection(
        [{ actor: trueObs, ctx: makeCtx({ illuminated: false, light: 'magical_darkness', darknessPriority: 100 }) }],
        makeTarget(),
      ).visible,
    ).toBe(false);
  });

  it('Blindsight works while blinded and through heavy darkness, but Echolocation/Blind Senses fails when deafened', () => {
    const blindObs = makeObserver({ blindsight: 30 }, ['blinded'], {
      activeVisionMode: 'blindsight',
      activeDetectionMode: 'blindsight',
    });
    expect(
      testTargetDetection(
        [{ actor: blindObs, ctx: makeCtx({ illuminated: false, light: 'magical_darkness', darknessPriority: 150 }) }],
        makeTarget(['invisible']),
      ).level,
    ).toBe(DETECTION_LEVELS.PRECISE);

    const batDeaf = makeObserver({ blindsight: 60 }, ['echolocation', 'deafened']);
    expect(testTargetDetection([{ actor: batDeaf, ctx: makeCtx() }], makeTarget()).visible).toBe(false);
  });

  it('Tremorsense is imprecise, ignores walls/darkness, fails when observer or target is flying/hovering', () => {
    const obs = makeObserver({ feelTremor: 60 });
    const res = testTargetDetection(
      [{ actor: obs, ctx: makeCtx({ hasSightLos: false, illuminated: false, light: 'darkness' }) }],
      makeTarget(),
    );
    expect(res.visible).toBe(true);
    expect(res.level).toBe(DETECTION_LEVELS.IMPRECISE);
    expect(res.filters).toContain('ping');
    expect(testTargetDetection([{ actor: obs, ctx: makeCtx({ hasSightLos: false }) }], makeTarget(['flying'])).visible).toBe(false);
    expect(testTargetDetection([{ actor: makeObserver({ feelTremor: 60 }, ['hovering']), ctx: makeCtx() }], makeTarget()).visible).toBe(
      false,
    );
  });

  it('Hearing uses sound LOS, is imprecise, blocked by deafened/inaudible/defeated', () => {
    expect(defaultHearingRangeFeet(10)).toBe(15);
    expect(defaultHearingRangeFeet(14)).toBe(25);
    expect(defaultHearingRangeFeet(2)).toBe(0);

    const obs = makeObserver({ hearing: 25 });
    const heard = testTargetDetection(
      [{ actor: obs, ctx: makeCtx({ distanceFeet: 20, hasSightLos: false, hasSoundLos: true, illuminated: false }) }],
      makeTarget(['invisible']),
    );
    expect(heard.level).toBe(DETECTION_LEVELS.IMPRECISE);
    expect(heard.filters).toContain('ping');
    expect(
      testTargetDetection([{ actor: obs, ctx: makeCtx({ distanceFeet: 20, hasSoundLos: true }) }], makeTarget(['inaudible'])).visible,
    ).toBe(false);
    expect(
      testTargetDetection([{ actor: obs, ctx: makeCtx({ distanceFeet: 20, hasSoundLos: false }) }], makeTarget()).visible,
    ).toBe(false);
    for (const status of ['deafened', 'defeated', 'petrified', 'sleeping', 'unconscious'] as const) {
      expect(testTargetDetection([
        { actor: makeObserver({ hearing: 25 }, [status]), ctx: makeCtx({ distanceFeet: 20, hasSoundLos: true }) },
      ], makeTarget()).visible).toBe(false);
    }
    // Inaudible blocks hearing, not other precise or imprecise senses.
    const silentGroundedTarget = makeTarget(['inaudible']);
    expect(testTargetDetection([
      { actor: makeObserver({ hearing: 25, feelTremor: 25 }), ctx: makeCtx({ distanceFeet: 20, hasSoundLos: true }) },
    ], silentGroundedTarget).matchedModes).toEqual(['feelTremor']);
  });

  it('Detect Evil & Good, Detect Poison & Disease, Detect Thoughts, Divine Sense, Eyes of the Grave, Life Sense, Blood Sense', () => {
    const obs = makeObserver({
      detectEvilAndGood: 30,
      detectPoisonAndDisease: 30,
      detectThoughts: 30,
      divineSense: 60,
      eyesOfTheGrave: 60,
      lifeSense: 60,
      bloodSense: 60,
    });

    // Fiend detected by Detect Evil & Good + Divine Sense
    const fiend = testTargetDetection(
      [{ actor: obs, ctx: makeCtx({ distanceFeet: 25, hasSightLos: true }) }],
      makeTarget([], { creatureType: 'fiend' }),
    );
    expect(fiend.level).toBe(DETECTION_LEVELS.IMPRECISE);
    expect(fiend.matchedModes).toContain('detectEvilAndGood');
    expect(fiend.matchedModes).toContain('divineSense');
    expect(fiend.filters).toContain('glow_yellow');

    // Mind Blank blocks Detect Evil & Good / Detect Thoughts, but NOT Divine Sense or Life Sense
    const mindBlankFiend = testTargetDetection(
      [{ actor: makeObserver({ detectEvilAndGood: 30, detectThoughts: 30, divineSense: 60 }), ctx: makeCtx({ distanceFeet: 25 }) }],
      makeTarget(['mindBlank', 'thinking'], { creatureType: 'fiend' }),
    );
    expect(mindBlankFiend.matchedModes).toEqual(['divineSense']);

    // Divine Sense ignores walls in 2024 rules, blocked by walls in legacy rules
    const divineObs = makeObserver({ divineSense: 60 });
    expect(
      testTargetDetection(
        [{ actor: divineObs, ctx: makeCtx({ distanceFeet: 25, hasSightLos: false }) }],
        makeTarget([], { creatureType: 'undead' }),
        { rulesVersion: '2024' },
      ).visible,
    ).toBe(true);
    expect(
      testTargetDetection(
        [{ actor: divineObs, ctx: makeCtx({ distanceFeet: 25, hasSightLos: false }) }],
        makeTarget([], { creatureType: 'undead' }),
        { rulesVersion: 'legacy' },
      ).visible,
    ).toBe(false);

    // Blood Sense detects bleeding constructs, ignores non-bleeding constructs
    const bloodObs = makeObserver({ bloodSense: 60 });
    expect(
      testTargetDetection([{ actor: bloodObs, ctx: makeCtx({ hasSightLos: false }) }], makeTarget([], { creatureType: 'construct' })).visible,
    ).toBe(false);
    expect(
      testTargetDetection([{ actor: bloodObs, ctx: makeCtx({ hasSightLos: false }) }], makeTarget(['bleeding'], { creatureType: 'construct' }))
        .filters,
    ).toContain('glow_red');
  });

  it('Detect Magic, See Invisibility, Ethereal Sight, and Witch Sight delegate to precise sight', () => {
    // Detect Magic requires seeing the target with a precise sight mode
    const mage = makeObserver({ lightPerception: Infinity, detectMagic: 30 });
    const litMagic = testTargetDetection(
      [{ actor: mage, ctx: makeCtx({ distanceFeet: 20, illuminated: true }) }],
      makeTarget(['magical']),
    );
    expect(litMagic.level).toBe(DETECTION_LEVELS.PRECISE);
    expect(litMagic.matchedModes).toContain('detectMagic');
    expect(litMagic.filters).toContain('glow_magenta');

    // In darkness without darkvision, Detect Magic cannot detect on its own
    const darkMagic = testTargetDetection(
      [{ actor: mage, ctx: makeCtx({ distanceFeet: 20, illuminated: false, light: 'darkness' }) }],
      makeTarget(['magical']),
    );
    expect(darkMagic.visible).toBe(false);

    // See Invisibility reveals invisible & ethereal targets when sight would otherwise see them
    const seer = makeObserver({ lightPerception: Infinity, seeInvisibility: Infinity });
    const inv = testTargetDetection([{ actor: seer, ctx: makeCtx({ illuminated: true }) }], makeTarget(['invisible']));
    expect(inv.level).toBe(DETECTION_LEVELS.PRECISE);
    expect(inv.filters).toContain('glow_teal');

    // Legacy Witch Sight reveals shapechangers when seen
    const witch = makeObserver({ lightPerception: Infinity, witchSight: 30 });
    const shape = testTargetDetection(
      [{ actor: witch, ctx: makeCtx({ distanceFeet: 20 }) }],
      makeTarget(['shapechanger']),
      { rulesVersion: 'legacy' },
    );
    expect(shape.matchedModes).toContain('witchSight');
    expect(shape.filters).toContain('glow_yellow');
  });

  it('Ghostly Gaze allows seeing through walls within 30 ft; Ethereal caps range at 60 ft', () => {
    const ghostly = makeObserver({ basicSight: 60 }, ['ghostlyGaze'], { unconstrainedRadiusFeet: 30 });
    expect(
      testTargetDetection([{ actor: ghostly, ctx: makeCtx({ distanceFeet: 25, hasSightLos: false }) }], makeTarget()).level,
    ).toBe(DETECTION_LEVELS.PRECISE);
    expect(
      testTargetDetection([{ actor: ghostly, ctx: makeCtx({ distanceFeet: 40, hasSightLos: false }) }], makeTarget()).visible,
    ).toBe(false);

    const etherealObs = makeObserver({ basicSight: 120 }, ['ethereal']);
    expect(testTargetDetection([{ actor: etherealObs, ctx: makeCtx({ distanceFeet: 60 }) }], makeTarget()).visible).toBe(true);
    expect(testTargetDetection([{ actor: etherealObs, ctx: makeCtx({ distanceFeet: 65 }) }], makeTarget()).visible).toBe(false);
  });

  it('Thermal Vision detects warm-blooded creatures and burning targets', () => {
    const obs = makeObserver({ thermalVision: 60 });
    expect(testTargetDetection([{ actor: obs, ctx: makeCtx() }], makeTarget([], { creatureType: 'humanoid' })).filters).toContain(
      'glow_orange',
    );
    expect(testTargetDetection([{ actor: obs, ctx: makeCtx() }], makeTarget([], { creatureType: 'undead' })).visible).toBe(false);
    expect(testTargetDetection([{ actor: obs, ctx: makeCtx() }], makeTarget(['burning'], { creatureType: 'undead' })).visible).toBe(true);
  });
});

describe('vision-5e multilingual feature/effect matcher & HUD vision modes', () => {
  it('matches English and Portuguese (BR) feats/effects and extracts metric/feet ranges', () => {
    expect(extractRangeFeetFromDescription('The creature senses life within 60 feet.')).toBe(60);
    expect(extractRangeFeetFromDescription('Sente vida num raio de 18 metros.')).toBe(60);

    const pc = deriveActorVision5eExtras({
      kind: 'character',
      passivePerception: 14,
      features: [{ name: 'Invocação Mística: Visão Diabólica' }, { name: 'Visão Umbral' }],
      activeEffects: [{ name: 'Detectar Magia' }, { name: 'Olhar Fantasmagórico' }],
      hasVisibleMagicItem: true,
      speaksLanguageOrTelepathy: true,
    });
    expect(pc.detectionModes.hearing).toBe(25);
    expect(pc.detectionModes.devilsSight).toBe(120);
    expect(pc.detectionModes.detectMagic).toBe(30);
    expect(pc.detectionModes.basicSight).toBe(30);
    expect(pc.unconstrainedRadiusFeet).toBe(30);
    expect(pc.statuses.has('umbralSight')).toBe(true);
    expect(pc.statuses.has('ghostlyGaze')).toBe(true);
    expect(pc.statuses.has('magical')).toBe(true);
    expect(pc.statuses.has('thinking')).toBe(true);
  });

  it('selects active and HUD-selectable vision modes 1-to-1 with TokenDocument & TokenHUD', () => {
    const enriched = enrichVisionProfile({
      base: { ...DEFAULT_VISION_PROFILE, darkvisionFeet: 60, blindsightFeet: 30, truesightFeet: 120 },
      preferredVisionMode: 'blindsight',
    });
    expect(enriched.activeVisionMode).toBe('blindsight');
    expect(enriched.selectableVisionModes).toEqual(['blindsight', 'darkvision', 'truesight']);
    expect(getSelectableVisionModes({ basicSight: 60 })).toEqual(['darkvision']);

    const auto = resolveActiveVisionMode({ basicSight: 60, blindsight: 30 }, null, new Set());
    expect(auto.visionMode).toBe('darkvision');
    expect(auto.rangeFeet).toBe(60);

    const ethereal = resolveActiveVisionMode({ seeAll: 120 }, 'truesight', new Set(['ethereal']));
    expect(ethereal.visionMode).toBe('etherealness');
    expect(ethereal.rangeFeet).toBe(60);

    const obsActor = buildObserverVisionActor('t1', enriched);
    expect(obsActor.activeDetectionMode).toBe('blindsight');
  });

  it('Spectator Mode grants vision from other players tokens when all owned tokens are defeated/petrified/unconscious', () => {
    const tokens = [
      { id: 'p1-hero', hidden: false, hasSight: true, isOwnedByViewer: true, isOwnedByAnyPlayer: true, statuses: new Set<VisionStatus>(['unconscious']) },
      { id: 'p2-ally', hidden: false, hasSight: true, isOwnedByViewer: false, isOwnedByAnyPlayer: true, statuses: new Set<VisionStatus>() },
      { id: 'npc-goblin', hidden: false, hasSight: true, isOwnedByViewer: false, isOwnedByAnyPlayer: false, statuses: new Set<VisionStatus>() },
    ];
    const spectatorIds = resolveObserverTokenIdsWithSpectator(tokens, true);
    expect(spectatorIds.has('p1-hero')).toBe(true);
    expect(spectatorIds.has('p2-ally')).toBe(true);
    expect(spectatorIds.has('npc-goblin')).toBe(false);

    // Disabled spectator mode keeps only own token
    const noSpecIds = resolveObserverTokenIdsWithSpectator(tokens, false);
    expect(noSpecIds.has('p2-ally')).toBe(false);

    // Awake owned token does not trigger spectator mode
    const [hero, ally] = tokens;
    const awakeTokens = [
      ...(hero ? [{ ...hero, statuses: new Set<VisionStatus>() }] : []),
      ...(ally ? [ally] : []),
    ];
    const awakeIds = resolveObserverTokenIdsWithSpectator(awakeTokens, true);
    expect(awakeIds.has('p2-ally')).toBe(false);
  });
});
