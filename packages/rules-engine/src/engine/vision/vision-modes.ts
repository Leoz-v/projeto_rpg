import type {
  DetectionModeId,
  DetectionModeRangeMap,
  SelectableVisionModeId,
  VisionModeId,
  VisionModeSpec,
  VisionStatus,
} from './types';

/**
 * Modos de visão 1-para-1 com `vision-5e/scripts/vision-modes/` e `token-document.mjs`.
 */

export const VISION_TO_DETECTION_MODE_MAPPING: Readonly<Record<SelectableVisionModeId, DetectionModeId>> = {
  truesight: 'seeAll',
  blindsight: 'blindsight',
  devilsSight: 'devilsSight',
  darkvision: 'basicSight',
};

const VISION_PRIORITY_ORDER: readonly SelectableVisionModeId[] = [
  'truesight',
  'blindsight',
  'devilsSight',
  'darkvision',
];

export const VISION_MODES: Readonly<Record<VisionModeId, VisionModeSpec>> = {
  blindsight: {
    id: 'blindsight',
    labelPtBr: 'Visão às Cegas',
    mappedDetectionMode: 'blindsight',
    selectable: true,
    perceivesLight: false,
    animated: true,
    defaults: { contrast: 0.3, saturation: -1, brightness: 0 },
  },
  darkvision: {
    id: 'darkvision',
    labelPtBr: 'Visão no Escuro',
    mappedDetectionMode: 'basicSight',
    selectable: true,
    perceivesLight: true,
    animated: false,
    defaults: { contrast: 0, saturation: -1, brightness: 0.1 },
  },
  devilsSight: {
    id: 'devilsSight',
    labelPtBr: 'Visão Diabólica',
    mappedDetectionMode: 'devilsSight',
    selectable: true,
    perceivesLight: true,
    animated: false,
    defaults: { contrast: 0, saturation: 0, brightness: 1 },
  },
  truesight: {
    id: 'truesight',
    labelPtBr: 'Visão Verdadeira',
    mappedDetectionMode: 'seeAll',
    selectable: true,
    perceivesLight: true,
    animated: false,
    defaults: { contrast: 0, saturation: 0, brightness: 1 },
  },
  etherealness: {
    id: 'etherealness',
    labelPtBr: 'Forma Etérea',
    mappedDetectionMode: null,
    selectable: false,
    perceivesLight: true,
    animated: false,
    defaults: { contrast: 0, saturation: -1, brightness: 0 },
  },
};

export interface ResolvedActiveVision {
  readonly visionMode: VisionModeId;
  readonly detectionMode: DetectionModeId;
  readonly rangeFeet: number;
  readonly darknessPriority: number;
  readonly disabled: boolean;
}

/**
 * Verifica se a fonte de visão está desabilitada por condições (1-para-1 com `Token#_getVisionSourceData`).
 */
export function isVisionSourceDisabled(
  statuses: ReadonlySet<VisionStatus>,
  detectionMode: DetectionModeId,
): { readonly sightDisabled: boolean; readonly lightDisabled: boolean } {
  if (
    statuses.has('burrowing') ||
    statuses.has('defeated') ||
    statuses.has('petrified') ||
    statuses.has('sleeping') ||
    statuses.has('unconscious')
  ) {
    return { sightDisabled: true, lightDisabled: true };
  }

  let sightDisabled = false;
  let lightDisabled = false;

  if (statuses.has('blinded')) {
    lightDisabled = true;
    if (detectionMode !== 'blindsight') {
      sightDisabled = true;
    }
  }

  if (
    detectionMode === 'blindsight' &&
    (statuses.has('blindSenses') || statuses.has('echolocation')) &&
    statuses.has('deafened')
  ) {
    sightDisabled = true;
  }

  return { sightDisabled, lightDisabled };
}

/**
 * Prioridade da fonte de visão contra fontes de escuridão mágica (1-para-1 com `Token#_getVisionSourceData`).
 * - `basicSight` (Darkvision): `100` se tiver traço `devilsSight`, senão `0`.
 * - `blindsight`: `Infinity` (vê através de escuridão mágica e névoa).
 * - `devilsSight` / `seeAll` (Truesight): `100` (vê através de escuridão mágica com prioridade < 100).
 */
export function visionSourceDarknessPriority(
  detectionMode: DetectionModeId,
  statuses: ReadonlySet<VisionStatus>,
): number {
  switch (detectionMode) {
    case 'basicSight':
      return statuses.has('devilsSight') ? 100 : 0;
    case 'blindsight':
      return Infinity;
    case 'devilsSight':
    case 'seeAll':
      return 100;
    default:
      return 0;
  }
}

/**
 * Lista os modos de visão selecionáveis no HUD do token (1-para-1 com `TokenHUD##getSelectableVisionModes`).
 * Exibidos no HUD quando há pelo menos 2 modos disponíveis.
 */
export function getSelectableVisionModes(
  detectionModes: Readonly<DetectionModeRangeMap>,
): SelectableVisionModeId[] {
  const modes: SelectableVisionModeId[] = [];
  for (const visionModeId of ['blindsight', 'darkvision', 'devilsSight', 'truesight'] as const) {
    const detId = VISION_TO_DETECTION_MODE_MAPPING[visionModeId];
    const range = detectionModes[detId];
    if (range !== undefined && range > 0) {
      modes.push(visionModeId);
    }
  }
  modes.sort((a, b) => VISION_MODES[a].labelPtBr.localeCompare(VISION_MODES[b].labelPtBr, 'pt-BR'));
  return modes;
}

/**
 * Resolve o modo de visão ativo e alcance do token (1-para-1 com `TokenDocument#_prepareSight`
 * + override de `etherealness` em `Token#_getVisionSourceData`).
 */
export function resolveActiveVisionMode(
  detectionModes: Readonly<DetectionModeRangeMap>,
  preferredMode: SelectableVisionModeId | null | undefined,
  statuses: ReadonlySet<VisionStatus>,
): ResolvedActiveVision {
  let chosenVision: VisionModeId = 'darkvision';
  let chosenDetection: DetectionModeId = 'basicSight';
  let rangeFeet = 0;

  if (preferredMode) {
    const mapped = VISION_TO_DETECTION_MODE_MAPPING[preferredMode];
    const r = detectionModes[mapped];
    if (r !== undefined && r > 0) {
      chosenVision = preferredMode;
      chosenDetection = mapped;
      rangeFeet = r;
    }
  }

  if (rangeFeet <= 0) {
    for (const candidate of VISION_PRIORITY_ORDER) {
      const mapped = VISION_TO_DETECTION_MODE_MAPPING[candidate];
      const r = detectionModes[mapped];
      if (r !== undefined && r > rangeFeet) {
        rangeFeet = r;
        chosenVision = candidate;
        chosenDetection = mapped;
      }
    }
  }

  if (statuses.has('ethereal')) {
    chosenVision = 'etherealness';
    rangeFeet = Math.min(rangeFeet, 60);
  }

  const { sightDisabled } = isVisionSourceDisabled(statuses, chosenDetection);
  const darknessPriority = visionSourceDarknessPriority(chosenDetection, statuses);

  return {
    visionMode: chosenVision,
    detectionMode: chosenDetection,
    rangeFeet: sightDisabled ? 0 : rangeFeet,
    darknessPriority,
    disabled: sightDisabled,
  };
}
