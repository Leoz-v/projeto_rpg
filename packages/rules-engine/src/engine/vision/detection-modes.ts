import {
  DETECTION_LEVELS,
  type DetectionFilterKind,
  type DetectionLevel,
  type DetectionModeId,
  type DetectionType,
  type DetectionWallMode,
  type ObserverVisionActor,
  type PointDetectionContext,
  type RulesVersion,
  type TargetDetectionResult,
  type TargetVisionActor,
  type VisionStatus,
} from './types';
import { VISION_MODES } from './vision-modes';

/**
 * Todos os 20 modos de detecção de `vision-5e/scripts/detection-modes/` e o motor
 * de resolução multi-observador (`CanvasVisibility#testVisibility`), em TypeScript puro.
 */

export interface DetectionModeDefinition {
  readonly id: DetectionModeId;
  readonly labelPtBr: string;
  readonly type: DetectionType;
  readonly walls: DetectionWallMode;
  readonly angle: boolean;
  readonly imprecise: boolean;
  readonly important: boolean;
  readonly sort: number;
  readonly legacyOnly?: boolean;
  /** Prioridade contra escuridão mágica (`0` = bloqueado por qualquer escuridão mágica; `100` = vê < 100; `Infinity` = ignora). */
  readonly darknessPriority: number | ((observer: ObserverVisionActor) => number);
  /** Se verdadeiro, requer que outro modo de visão preciso enxergue o alvo (ex.: Detect Magic, See Invisibility, Ethereal Sight, Witch Sight). */
  readonly delegatesToPreciseSight?: {
    readonly stripTargetStatuses?: readonly VisionStatus[];
  };
  canDetect(observer: ObserverVisionActor, target: TargetVisionActor, rulesVersion: RulesVersion): boolean;
  testPoint?(
    observer: ObserverVisionActor,
    target: TargetVisionActor,
    ctx: PointDetectionContext,
    rulesVersion: RulesVersion,
  ): boolean;
  getDetectionFilter(observer: ObserverVisionActor, target: TargetVisionActor, ctx: PointDetectionContext): DetectionFilterKind;
}

function isTargetEtherealBlocked(
  observer: ObserverVisionActor,
  target: TargetVisionActor,
  allowMaterial: boolean,
): boolean {
  if (!target.statuses.has('ethereal')) return false;
  if (observer.statuses.has('ethereal')) return false;
  if (allowMaterial && target.statuses.has('material')) return false;
  return true;
}

function isObserverVisionIncapacitated(observer: ObserverVisionActor): boolean {
  return (
    observer.statuses.has('burrowing') ||
    observer.statuses.has('defeated') ||
    observer.statuses.has('petrified') ||
    observer.statuses.has('sleeping') ||
    observer.statuses.has('unconscious')
  );
}

function canDetectSpellBase(observer: ObserverVisionActor, target: TargetVisionActor): boolean {
  if (
    target.statuses.has('burrowing') ||
    isTargetEtherealBlocked(observer, target, true) ||
    target.statuses.has('mindBlank') ||
    target.statuses.has('nondetection')
  ) {
    return false;
  }
  return !isObserverVisionIncapacitated(observer);
}

function insideDarkness(ctx: PointDetectionContext): boolean {
  return ctx.light === 'magical_darkness' || ctx.darknessPriority > 0;
}

const EVIL_AND_GOOD_TYPES = new Set(['aberration', 'celestial', 'elemental', 'fey', 'fiend', 'undead']);
const DIVINE_SENSE_TYPES = new Set(['celestial', 'fiend', 'undead']);
const BLOOD_SENSE_EXCLUDED_TYPES = new Set(['construct', 'elemental', 'ooze', 'plant', 'undead']);
const WARM_BLOODED_TYPES = new Set(['beast', 'celestial', 'dragon', 'fey', 'fiend', 'giant', 'humanoid', 'monstrosity']);

export const DETECTION_MODES: Readonly<Record<DetectionModeId, DetectionModeDefinition>> = {
  lightPerception: {
    id: 'lightPerception',
    labelPtBr: 'Percepção de Luz',
    type: 'sight',
    walls: 'sight',
    angle: true,
    imprecise: false,
    important: false,
    sort: -8,
    darknessPriority: 0,
    canDetect(observer, target) {
      if (
        target.statuses.has('burrowing') ||
        isTargetEtherealBlocked(observer, target, true) ||
        target.statuses.has('invisible')
      ) {
        return false;
      }
      if (observer.statuses.has('blinded') || isObserverVisionIncapacitated(observer)) {
        return false;
      }
      return true;
    },
    testPoint(_observer, target, ctx) {
      return ctx.illuminated || target.statuses.has('burning');
    },
    getDetectionFilter(observer, target, ctx) {
      const modeSpec = VISION_MODES[observer.activeVisionMode];
      if (modeSpec.perceivesLight && (!target.statuses.has('burning') || ctx.illuminated)) {
        return 'none';
      }
      return 'outline';
    },
  },

  basicSight: {
    id: 'basicSight',
    labelPtBr: 'Visão no Escuro',
    type: 'sight',
    walls: 'sight',
    angle: true,
    imprecise: false,
    important: false,
    sort: -7,
    darknessPriority: (observer) => (observer.statuses.has('devilsSight') ? 100 : 0),
    canDetect(observer, target) {
      if (
        target.statuses.has('burrowing') ||
        isTargetEtherealBlocked(observer, target, true) ||
        target.statuses.has('invisible') ||
        target.statuses.has('umbralSight')
      ) {
        return false;
      }
      if (observer.statuses.has('blinded') || isObserverVisionIncapacitated(observer)) {
        return false;
      }
      return true;
    },
    getDetectionFilter(observer, _target, ctx) {
      if (
        observer.activeDetectionMode === 'basicSight' &&
        (!observer.statuses.has('devilsSight') || !insideDarkness(ctx))
      ) {
        return 'none';
      }
      return 'outline';
    },
  },

  devilsSight: {
    id: 'devilsSight',
    labelPtBr: 'Visão Diabólica',
    type: 'sight',
    walls: 'sight',
    angle: true,
    imprecise: false,
    important: false,
    sort: -6,
    darknessPriority: 100,
    canDetect(observer, target) {
      if (
        target.statuses.has('burrowing') ||
        isTargetEtherealBlocked(observer, target, true) ||
        target.statuses.has('invisible')
      ) {
        return false;
      }
      if (observer.statuses.has('blinded') || isObserverVisionIncapacitated(observer)) {
        return false;
      }
      return true;
    },
    getDetectionFilter(observer, _target, ctx) {
      if (observer.activeDetectionMode === 'devilsSight' && !insideDarkness(ctx)) {
        return 'none';
      }
      return 'outline';
    },
  },

  seeAll: {
    id: 'seeAll',
    labelPtBr: 'Visão Verdadeira',
    type: 'sight',
    walls: 'sight',
    angle: true,
    imprecise: false,
    important: false,
    sort: -5,
    darknessPriority: 100,
    canDetect(observer, target) {
      if (target.statuses.has('burrowing')) return false;
      if (observer.statuses.has('blinded') || isObserverVisionIncapacitated(observer)) {
        return false;
      }
      return true;
    },
    getDetectionFilter(observer, _target, ctx) {
      if (observer.activeDetectionMode === 'seeAll' && !insideDarkness(ctx)) {
        return 'none';
      }
      return 'outline';
    },
  },

  blindsight: {
    id: 'blindsight',
    labelPtBr: 'Visão às Cegas',
    type: 'sight',
    walls: 'sight',
    angle: true,
    imprecise: false,
    important: false,
    sort: -4,
    darknessPriority: Infinity,
    canDetect(observer, target) {
      if (target.statuses.has('burrowing') || isTargetEtherealBlocked(observer, target, true)) {
        return false;
      }
      if (isObserverVisionIncapacitated(observer)) {
        return false;
      }
      if (
        (observer.statuses.has('blindSenses') || observer.statuses.has('echolocation')) &&
        observer.statuses.has('deafened')
      ) {
        return false;
      }
      return true;
    },
    getDetectionFilter(observer, _target, ctx) {
      if (observer.activeDetectionMode === 'blindsight' && !insideDarkness(ctx)) {
        return 'none';
      }
      return 'outline_wave';
    },
  },

  feelTremor: {
    id: 'feelTremor',
    labelPtBr: 'Sentido Sísmico',
    type: 'move',
    walls: 'none',
    angle: false,
    imprecise: true,
    important: false,
    sort: -3,
    darknessPriority: Infinity,
    canDetect(observer, target) {
      if (
        target.statuses.has('defeated') ||
        isTargetEtherealBlocked(observer, target, false) ||
        target.statuses.has('flying') ||
        target.statuses.has('hovering') ||
        target.statuses.has('object') ||
        target.statuses.has('petrified')
      ) {
        return false;
      }
      if (
        observer.statuses.has('defeated') ||
        observer.statuses.has('flying') ||
        observer.statuses.has('hovering') ||
        observer.statuses.has('petrified') ||
        observer.statuses.has('unconscious')
      ) {
        return false;
      }
      return true;
    },
    getDetectionFilter: () => 'ping',
  },

  blindsense: {
    id: 'blindsense',
    labelPtBr: 'Sentido Cego',
    type: 'other',
    walls: 'sight',
    angle: false,
    imprecise: true,
    important: false,
    sort: -2,
    legacyOnly: true,
    darknessPriority: Infinity,
    canDetect(observer, target) {
      if (
        target.statuses.has('burrowing') ||
        target.statuses.has('defeated') ||
        isTargetEtherealBlocked(observer, target, false) ||
        target.statuses.has('object') ||
        target.statuses.has('petrified')
      ) {
        return false;
      }
      if (
        observer.statuses.has('burrowing') ||
        observer.statuses.has('deafened') ||
        observer.statuses.has('defeated') ||
        observer.statuses.has('petrified') ||
        observer.statuses.has('unconscious')
      ) {
        return false;
      }
      return true;
    },
    getDetectionFilter: () => 'ping',
  },

  hearing: {
    id: 'hearing',
    labelPtBr: 'Audição',
    type: 'sound',
    walls: 'sound_reversed',
    angle: false,
    imprecise: true,
    important: false,
    sort: -1,
    darknessPriority: Infinity,
    canDetect(observer, target) {
      if (
        target.statuses.has('defeated') ||
        isTargetEtherealBlocked(observer, target, false) ||
        target.statuses.has('inaudible') ||
        target.statuses.has('petrified')
      ) {
        return false;
      }
      if (
        observer.statuses.has('defeated') ||
        observer.statuses.has('deafened') ||
        observer.statuses.has('petrified') ||
        observer.statuses.has('sleeping') ||
        observer.statuses.has('unconscious')
      ) {
        return false;
      }
      return true;
    },
    getDetectionFilter: () => 'ping',
  },

  bloodSense: {
    id: 'bloodSense',
    labelPtBr: 'Percepção do Sangue',
    type: 'other',
    walls: 'none',
    angle: false,
    imprecise: true,
    important: true,
    sort: 0,
    darknessPriority: Infinity,
    canDetect(observer, target) {
      if (isTargetEtherealBlocked(observer, target, false)) return false;
      if (
        observer.statuses.has('defeated') ||
        observer.statuses.has('petrified') ||
        observer.statuses.has('unconscious')
      ) {
        return false;
      }
      if (target.statuses.has('bleeding')) return true;
      if (
        !target.creatureType ||
        target.immuneToBleeding ||
        target.statuses.has('object') ||
        target.statuses.has('petrified')
      ) {
        return false;
      }
      return !BLOOD_SENSE_EXCLUDED_TYPES.has(target.creatureType);
    },
    getDetectionFilter: () => 'glow_red',
  },

  detectEvilAndGood: {
    id: 'detectEvilAndGood',
    labelPtBr: 'Detectar o Bem e o Mal',
    type: 'other',
    walls: 'sight',
    angle: false,
    imprecise: true,
    important: true,
    sort: 0,
    darknessPriority: Infinity,
    canDetect(observer, target) {
      if (!canDetectSpellBase(observer, target)) return false;
      if (target.statuses.has('object') || target.statuses.has('petrified')) return false;
      if (target.statuses.has('revenance')) return true;
      return target.creatureType !== undefined && target.creatureType !== null && EVIL_AND_GOOD_TYPES.has(target.creatureType);
    },
    getDetectionFilter: () => 'glow_yellow',
  },

  detectMagic: {
    id: 'detectMagic',
    labelPtBr: 'Detectar Magia',
    type: 'other',
    walls: 'sight',
    angle: false,
    imprecise: false,
    important: true,
    sort: 0,
    darknessPriority: Infinity,
    delegatesToPreciseSight: {},
    canDetect(observer, target) {
      if (!canDetectSpellBase(observer, target)) return false;
      return target.statuses.has('magical');
    },
    getDetectionFilter: () => 'glow_magenta',
  },

  detectPoisonAndDisease: {
    id: 'detectPoisonAndDisease',
    labelPtBr: 'Detectar Veneno e Doença',
    type: 'other',
    walls: 'sight',
    angle: false,
    imprecise: true,
    important: true,
    sort: 0,
    darknessPriority: Infinity,
    canDetect(observer, target) {
      if (!canDetectSpellBase(observer, target)) return false;
      return (
        target.statuses.has('diseased') ||
        target.statuses.has('poisoned') ||
        target.statuses.has('poisonous')
      );
    },
    getDetectionFilter: () => 'glow_green',
  },

  detectThoughts: {
    id: 'detectThoughts',
    labelPtBr: 'Detectar Pensamentos',
    type: 'other',
    walls: 'sight',
    angle: false,
    imprecise: true,
    important: true,
    sort: 0,
    darknessPriority: Infinity,
    canDetect(observer, target) {
      if (!canDetectSpellBase(observer, target)) return false;
      if (target.statuses.has('defeated')) return false;
      return target.statuses.has('thinking');
    },
    getDetectionFilter: () => 'glow_cyan',
  },

  divineSense: {
    id: 'divineSense',
    labelPtBr: 'Sentido Divino',
    type: 'other',
    walls: 'none',
    angle: false,
    imprecise: true,
    important: true,
    sort: 0,
    darknessPriority: Infinity,
    canDetect(observer, target) {
      if (
        target.statuses.has('burrowing') ||
        isTargetEtherealBlocked(observer, target, true) ||
        target.statuses.has('object') ||
        target.statuses.has('petrified')
      ) {
        return false;
      }
      if (isObserverVisionIncapacitated(observer)) return false;
      if (target.statuses.has('revenance')) return true;
      return target.creatureType !== undefined && target.creatureType !== null && DIVINE_SENSE_TYPES.has(target.creatureType);
    },
    getDetectionFilter: () => 'glow_yellow',
  },

  etherealSight: {
    id: 'etherealSight',
    labelPtBr: 'Visão Etérea',
    type: 'other',
    walls: 'none',
    angle: false,
    imprecise: false,
    important: false,
    sort: 1,
    darknessPriority: Infinity,
    delegatesToPreciseSight: { stripTargetStatuses: ['ethereal'] },
    canDetect(observer, target) {
      return !observer.statuses.has('defeated') && target.statuses.has('ethereal');
    },
    getDetectionFilter: () => 'glow_teal',
  },

  eyesOfTheGrave: {
    id: 'eyesOfTheGrave',
    labelPtBr: 'Olhos da Sepultura',
    type: 'other',
    walls: 'sight',
    angle: false,
    imprecise: true,
    important: true,
    sort: 0,
    darknessPriority: Infinity,
    canDetect(observer, target) {
      if (
        target.statuses.has('burrowing') ||
        isTargetEtherealBlocked(observer, target, true) ||
        target.statuses.has('nondetection') ||
        target.statuses.has('object') ||
        target.statuses.has('petrified')
      ) {
        return false;
      }
      if (isObserverVisionIncapacitated(observer)) return false;
      if (target.statuses.has('revenance')) return true;
      return target.creatureType === 'undead';
    },
    getDetectionFilter: () => 'glow_yellow',
  },

  lifeSense: {
    id: 'lifeSense',
    labelPtBr: 'Percepção da Vida',
    type: 'other',
    walls: 'none',
    angle: false,
    imprecise: true,
    important: true,
    sort: 0,
    darknessPriority: Infinity,
    canDetect(observer, target) {
      if (
        !target.creatureType ||
        target.statuses.has('defeated') ||
        isTargetEtherealBlocked(observer, target, true) ||
        target.statuses.has('object') ||
        target.statuses.has('petrified')
      ) {
        return false;
      }
      if (target.creatureType === 'construct' || target.creatureType === 'undead') return false;
      if (
        observer.statuses.has('defeated') ||
        observer.statuses.has('petrified') ||
        observer.statuses.has('unconscious')
      ) {
        return false;
      }
      return true;
    },
    getDetectionFilter: () => 'glow_red',
  },

  seeInvisibility: {
    id: 'seeInvisibility',
    labelPtBr: 'Ver o Invisível',
    type: 'other',
    walls: 'none',
    angle: false,
    imprecise: false,
    important: false,
    sort: 0,
    darknessPriority: Infinity,
    delegatesToPreciseSight: { stripTargetStatuses: ['invisible', 'ethereal'] },
    canDetect(observer, target) {
      return (
        !observer.statuses.has('defeated') &&
        (target.statuses.has('invisible') || target.statuses.has('ethereal'))
      );
    },
    getDetectionFilter: () => 'glow_teal',
  },

  thermalVision: {
    id: 'thermalVision',
    labelPtBr: 'Visão Térmica',
    type: 'sight',
    walls: 'sight',
    angle: true,
    imprecise: false,
    important: false,
    sort: 0,
    darknessPriority: 0,
    canDetect(observer, target) {
      if (target.statuses.has('burrowing') || target.statuses.has('ethereal')) return false;
      if (
        observer.statuses.has('blinded') ||
        observer.statuses.has('burrowing') ||
        observer.statuses.has('defeated') ||
        observer.statuses.has('ethereal') ||
        observer.statuses.has('incapacitated') ||
        observer.statuses.has('petrified') ||
        observer.statuses.has('sleeping') ||
        observer.statuses.has('unconscious')
      ) {
        return false;
      }
      if (target.statuses.has('burning')) return true;
      if (!target.creatureType) return false;
      if (target.statuses.has('object') || target.statuses.has('petrified')) return false;
      if (typeof target.warmBloodedOverride === 'boolean') return target.warmBloodedOverride;
      return WARM_BLOODED_TYPES.has(target.creatureType);
    },
    getDetectionFilter: () => 'glow_orange',
  },

  witchSight: {
    id: 'witchSight',
    labelPtBr: 'Visão da Bruxa',
    type: 'other',
    walls: 'none',
    angle: false,
    imprecise: false,
    important: true,
    sort: 1,
    legacyOnly: true,
    darknessPriority: Infinity,
    delegatesToPreciseSight: {},
    canDetect(observer, target) {
      return (
        !observer.statuses.has('defeated') &&
        target.statuses.has('shapechanger') &&
        !target.statuses.has('petrified')
      );
    },
    getDetectionFilter: () => 'glow_yellow',
  },
};

export interface DetectionTestOptions {
  readonly rulesVersion?: RulesVersion;
}

interface CandidateTest {
  readonly def: DetectionModeDefinition;
  readonly observer: ObserverVisionActor;
  readonly rangeFeet: number;
  readonly ctx: PointDetectionContext;
}

function effectiveWallMode(def: DetectionModeDefinition, rulesVersion: RulesVersion): DetectionWallMode {
  // Legacy Divine Sense is restricted by sight-blocking walls (vision-5e/_index.mjs line 187).
  if (def.id === 'divineSense' && rulesVersion === 'legacy') return 'sight';
  return def.walls;
}

function effectiveDarknessPriority(def: DetectionModeDefinition, observer: ObserverVisionActor): number {
  return typeof def.darknessPriority === 'function' ? def.darknessPriority(observer) : def.darknessPriority;
}

function testSingleMode(
  def: DetectionModeDefinition,
  observer: ObserverVisionActor,
  rangeFeet: number,
  target: TargetVisionActor,
  ctx: PointDetectionContext,
  rulesVersion: RulesVersion,
  allowDelegation: boolean,
): boolean {
  if (def.legacyOnly && rulesVersion !== 'legacy') return false;
  if (rangeFeet <= 0) return false;

  // Ethereal observers have all detection ranges capped at 60 ft (token-document.mjs line 40).
  const cappedRange = observer.statuses.has('ethereal') ? Math.min(rangeFeet, 60) : rangeFeet;
  if (ctx.distanceFeet > cappedRange) return false;

  if (!def.canDetect(observer, target, rulesVersion)) return false;

  if (def.angle && !ctx.withinAngle) return false;

  // Wall check (Ghostly Gaze unconstrainedRadiusFeet bypasses sight walls within 30 ft).
  const wallMode = effectiveWallMode(def, rulesVersion);
  if (wallMode === 'sight') {
    const withinUnconstrained =
      observer.unconstrainedRadiusFeet > 0 && ctx.distanceFeet <= observer.unconstrainedRadiusFeet;
    if (!ctx.hasSightLos && !withinUnconstrained) return false;
  } else if (wallMode === 'sound_reversed') {
    if (!ctx.hasSoundLos) return false;
  }

  // Magical darkness priority check.
  if (ctx.light === 'magical_darkness' || ctx.darknessPriority > 0) {
    const modePriority = effectiveDarknessPriority(def, observer);
    // In vision-5e: blocked when priority <= darknessSource.priority (default darkness = 0; heavy = 100).
    // Standard darkness spell has darknessPriority 50 (so priority 0 is blocked, priority 100 and Infinity see through).
    if (modePriority <= ctx.darknessPriority) return false;
  }

  if (def.testPoint && !def.testPoint(observer, target, ctx, rulesVersion)) {
    return false;
  }

  if (def.delegatesToPreciseSight && allowDelegation) {
    const strip = def.delegatesToPreciseSight.stripTargetStatuses;
    let delegatedTarget = target;
    if (strip && strip.length > 0) {
      const nextStatuses = new Set(target.statuses);
      for (const s of strip) nextStatuses.delete(s);
      delegatedTarget = { ...target, statuses: nextStatuses };
    }

    // Check if any precise SIGHT detection mode on THIS observer sees the (optionally stripped) target.
    for (const [modeId, modeRange] of Object.entries(observer.detectionModes) as [DetectionModeId, number | undefined][]) {
      if (modeRange === undefined || modeRange <= 0) continue;
      if (modeId === def.id) continue;
      const sightDef = DETECTION_MODES[modeId];
      if (sightDef.type !== 'sight' || sightDef.imprecise) continue;
      if (testSingleMode(sightDef, observer, modeRange, delegatedTarget, ctx, rulesVersion, false)) {
        return true;
      }
    }
    return false;
  }

  return true;
}

/**
 * Testa a detecção de `target` contra um ou mais observadores (1-para-1 com `CanvasVisibility#testVisibility`).
 * Ordena os modos por: `important` DESC → `imprecise` ASC → ativo do observador DESC → `sort` ASC.
 * Continua testando após acertos `important` para acumular filtros/auras; para no primeiro acerto não-`important`.
 */
export function testTargetDetection(
  observers: readonly { readonly actor: ObserverVisionActor; readonly ctx: PointDetectionContext }[],
  target: TargetVisionActor,
  options?: DetectionTestOptions,
): TargetDetectionResult {
  const rulesVersion: RulesVersion = options?.rulesVersion ?? '2024';
  const candidates: CandidateTest[] = [];

  for (const { actor, ctx } of observers) {
    for (const [id, range] of Object.entries(actor.detectionModes) as [DetectionModeId, number | undefined][]) {
      if (range === undefined || range <= 0) continue;
      const def = DETECTION_MODES[id];
      if (def.legacyOnly && rulesVersion !== 'legacy') continue;
      candidates.push({ def, observer: actor, rangeFeet: range, ctx });
    }
  }

  candidates.sort((a, b) => {
    const impDiff = Number(b.def.important) - Number(a.def.important);
    if (impDiff !== 0) return impDiff;
    const imprecDiff = Number(a.def.imprecise) - Number(b.def.imprecise);
    if (imprecDiff !== 0) return imprecDiff;
    const activeDiff =
      Number(b.def.id === b.observer.activeDetectionMode) - Number(a.def.id === a.observer.activeDetectionMode);
    if (activeDiff !== 0) return activeDiff;
    return a.def.sort - b.def.sort;
  });

  let visible = false;
  let level: DetectionLevel = DETECTION_LEVELS.NONE;
  const filterSet = new Set<DetectionFilterKind>();
  const matchedModes: DetectionModeId[] = [];

  for (const c of candidates) {
    if (!testSingleMode(c.def, c.observer, c.rangeFeet, target, c.ctx, rulesVersion, true)) {
      continue;
    }

    visible = true;
    const modeLevel: DetectionLevel = c.def.imprecise ? DETECTION_LEVELS.IMPRECISE : DETECTION_LEVELS.PRECISE;
    if (modeLevel > level) level = modeLevel;
    matchedModes.push(c.def.id);

    const filter = c.def.getDetectionFilter(c.observer, target, c.ctx);
    if (filter !== 'none') {
      filterSet.add(filter);
    }

    if (!c.def.important) {
      break;
    }
  }

  return {
    visible,
    level,
    filters: [...filterSet],
    matchedModes,
  };
}
