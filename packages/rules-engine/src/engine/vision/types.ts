import type { CreatureType } from '../../schemas/common';
import type { LightLevel } from '../vision';

/**
 * Tipos e constantes da porta 1-para-1 do módulo `vision-5e` (D&D 5e / SRD 5.2.1).
 * Módulo puro em TypeScript sem dependências de UI, Electron, PixiJS ou Node.
 */

export const DETECTION_LEVELS = {
  NONE: 0,
  IMPRECISE: 1,
  PRECISE: 2,
} as const;

export type DetectionLevel = (typeof DETECTION_LEVELS)[keyof typeof DETECTION_LEVELS];
export type DetectionLevelName = 'none' | 'imprecise' | 'precise';

export function detectionLevelName(level: DetectionLevel): DetectionLevelName {
  if (level === DETECTION_LEVELS.PRECISE) return 'precise';
  if (level === DETECTION_LEVELS.IMPRECISE) return 'imprecise';
  return 'none';
}

export const SELECTABLE_VISION_MODE_IDS = ['blindsight', 'darkvision', 'devilsSight', 'truesight'] as const;
export type SelectableVisionModeId = (typeof SELECTABLE_VISION_MODE_IDS)[number];

export const VISION_MODE_IDS = ['blindsight', 'darkvision', 'devilsSight', 'truesight', 'etherealness'] as const;
export type VisionModeId = (typeof VISION_MODE_IDS)[number];

export const DETECTION_MODE_IDS = [
  'lightPerception',
  'basicSight',
  'devilsSight',
  'seeAll',
  'blindsight',
  'feelTremor',
  'blindsense',
  'hearing',
  'bloodSense',
  'detectEvilAndGood',
  'detectMagic',
  'detectPoisonAndDisease',
  'detectThoughts',
  'divineSense',
  'etherealSight',
  'eyesOfTheGrave',
  'lifeSense',
  'seeInvisibility',
  'thermalVision',
  'witchSight',
] as const;
export type DetectionModeId = (typeof DETECTION_MODE_IDS)[number];

export type DetectionType = 'sight' | 'sound' | 'move' | 'other';
export type DetectionWallMode = 'none' | 'sight' | 'sound_reversed';

export type DetectionFilterKind =
  | 'none'
  | 'outline'
  | 'outline_wave'
  | 'ping'
  | 'glow_yellow'
  | 'glow_magenta'
  | 'glow_green'
  | 'glow_cyan'
  | 'glow_teal'
  | 'glow_red'
  | 'glow_orange';

export const VISION_STATUSES = [
  'bleeding',
  'blindSenses',
  'blinded',
  'burning',
  'burrowing',
  'deafened',
  'defeated',
  'devilsSight',
  'diseased',
  'echolocation',
  'ethereal',
  'flying',
  'ghostlyGaze',
  'hovering',
  'inaudible',
  'incapacitated',
  'invisible',
  'magical',
  'material',
  'mindBlank',
  'nondetection',
  'object',
  'petrified',
  'poisoned',
  'poisonous',
  'revenance',
  'shapechanger',
  'sleeping',
  'thinking',
  'umbralSight',
  'unconscious',
] as const;
export type VisionStatus = (typeof VISION_STATUSES)[number];

/** Status especiais de visão que mestre/jogador podem alternar manualmente num token (inclui `inaudible`). */
export const TOGGLEABLE_VISION_STATUSES = [
  'inaudible',
  'ethereal',
  'burrowing',
  'flying',
  'hovering',
  'sleeping',
  'burning',
  'bleeding',
  'diseased',
  'mindBlank',
  'nondetection',
  'object',
] as const satisfies readonly VisionStatus[];
export type ToggleableVisionStatus = (typeof TOGGLEABLE_VISION_STATUSES)[number];

export type RulesVersion = '2024' | 'legacy';

export interface DetectionModeRangeMap {
  lightPerception?: number;
  basicSight?: number;
  devilsSight?: number;
  seeAll?: number;
  blindsight?: number;
  feelTremor?: number;
  blindsense?: number;
  hearing?: number;
  bloodSense?: number;
  detectEvilAndGood?: number;
  detectMagic?: number;
  detectPoisonAndDisease?: number;
  detectThoughts?: number;
  divineSense?: number;
  etherealSight?: number;
  eyesOfTheGrave?: number;
  lifeSense?: number;
  seeInvisibility?: number;
  thermalVision?: number;
  witchSight?: number;
}

export interface VisionModeSpec {
  readonly id: VisionModeId;
  readonly labelPtBr: string;
  readonly mappedDetectionMode: DetectionModeId | null;
  readonly selectable: boolean;
  readonly perceivesLight: boolean;
  readonly animated: boolean;
  readonly defaults: {
    readonly contrast: number;
    readonly saturation: number;
    readonly brightness: number;
  };
}

export interface ObserverVisionActor {
  readonly id: string;
  readonly detectionModes: Readonly<DetectionModeRangeMap>;
  readonly statuses: ReadonlySet<VisionStatus>;
  readonly activeVisionMode: VisionModeId;
  readonly activeDetectionMode: DetectionModeId;
  /** Raio em pés dentro do qual paredes não bloqueiam visão (Ghostly Gaze = 30 ft). */
  readonly unconstrainedRadiusFeet: number;
}

export interface TargetVisionActor {
  readonly id: string;
  readonly statuses: ReadonlySet<VisionStatus>;
  readonly creatureType?: CreatureType | null | undefined;
  readonly immuneToBleeding?: boolean | undefined;
  readonly warmBloodedOverride?: boolean | undefined;
}

/** Resultado geométrico pré-calculado entre um observador e um ponto/alvo. */
export interface PointDetectionContext {
  /** Distância euclidiana em pés entre observador e alvo. */
  readonly distanceFeet: number;
  /** Nível de iluminação efetivo no ponto do alvo. */
  readonly light: LightLevel;
  /** Prioridade máxima de fontes de escuridão mágica cobrindo o ponto (0 se não houver). */
  readonly darknessPriority: number;
  /** Se o ponto está iluminado por luz ambiente/fonte (bright ou dim). */
  readonly illuminated: boolean;
  /** Linha de visão livre de paredes que bloqueiam visão. */
  readonly hasSightLos: boolean;
  /** Linha de visão livre de paredes que bloqueiam som (direção invertida em `one_way`). */
  readonly hasSoundLos: boolean;
  /** Se o alvo está dentro do cone de visão (quando o modo exige ângulo). */
  readonly withinAngle: boolean;
}

export interface TargetDetectionResult {
  readonly visible: boolean;
  readonly level: DetectionLevel;
  readonly filters: readonly DetectionFilterKind[];
  readonly matchedModes: readonly DetectionModeId[];
}
