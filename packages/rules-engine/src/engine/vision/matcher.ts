import type { DetectionModeId, DetectionModeRangeMap, RulesVersion, VisionStatus } from './types';

/**
 * Derivação automática de modos de detecção e status especiais a partir de traços,
 * características, magias e efeitos ativos (1-para-1 com `vision-5e/scripts/actor.mjs`
 * e `utils.mjs`, incluindo suporte multilíngue EN, PT-BR, DE, FR e ES).
 */

type PatternNode = string | readonly PatternNode[];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compilePatternNode(node: PatternNode): string {
  if (typeof node === 'string') return escapeRegex(node);
  return `(?:${node.map((item) => (Array.isArray(item) ? item.map(compilePatternNode).join('') : escapeRegex(item as string))).join('|')})`;
}

class NameMatcher {
  private readonly regex: RegExp;
  private readonly groupToId: Map<string, string>;

  constructor(entries: Readonly<Record<string, readonly PatternNode[]>>) {
    const parts: string[] = [];
    this.groupToId = new Map();
    let idx = 0;
    for (const [id, patterns] of Object.entries(entries)) {
      if (patterns.length === 0) continue;
      const groupName = `g${idx++}`;
      this.groupToId.set(groupName, id);
      const body = patterns
        .map((p) => (typeof p === 'string' ? escapeRegex(p) : p.map(compilePatternNode).join('')))
        .join('|');
      parts.push(`(?<${groupName}>${body})`);
    }
    this.regex = new RegExp(`^(?:${parts.join('|')})$`, 'i');
  }

  match(name: string | undefined): string | undefined {
    if (typeof name !== 'string') return undefined;
    const trimmed = name.trim();
    if (trimmed.length === 0) return undefined;
    const m = this.regex.exec(trimmed);
    if (!m?.groups) return undefined;
    for (const [groupName, val] of Object.entries(m.groups)) {
      if (typeof val === 'string') return this.groupToId.get(groupName);
    }
    return undefined;
  }
}

/**
 * Fórmula padrão de alcance de audição em pés (1-para-1 com `vision-5e/scripts/settings.mjs`):
 * `15 + 2.5 * (passivePerception - 10)` (mínimo 0).
 */
export function defaultHearingRangeFeet(passivePerception: number): number {
  return Math.max(0, 15 + 2.5 * (passivePerception - 10));
}

/** Extrai alcance em pés de uma descrição textual (EN/PT-BR/DE/FR/ES, converte metros para pés × 10/3). */
export function extractRangeFeetFromDescription(description: string | undefined, fallbackFeet?: number): number | undefined {
  if (!description) return fallbackFeet;
  const plain = description.replace(/<[^>]*>/g, ' ');
  const m = /(?:^|\D)(?<range>[1-9]\d*)\s*(?:(?<ft>ft|feet|Fuß|pieds?|pies?|pés?)|(?<m>m|meters?|metres?|Meter|mètres?|metros?))(?=$|[\s.:,;])/i.exec(plain);
  if (!m?.groups?.['range']) return fallbackFeet;
  const value = Number(m.groups['range']);
  if (!Number.isFinite(value) || value <= 0) return fallbackFeet;
  if (m.groups['m'] !== undefined) {
    return Math.round((value * 10) / 3);
  }
  return value;
}

const MATERIAL_PLANE_VISIBLE_RE =
  / (?:visible on the Material Plane|auf der Materiellen Ebene sichtbar|visible sur le plan matériel|visible también en el Plano Material|visível no Plano Material)[ .,]/i;

const SHAPECHANGER_SUBTYPE_RE =
  /(?:^|[\s,;])(?:Shapechanger|Gestaltwandler|Métamorphe|Cambiaformas|Metamorfo)(?=$|[\s,;])/i;

const DATABASE: Readonly<Record<string, readonly PatternNode[]>> = {
  blindSenses: ['Blind Senses', 'Blinde Sinne', 'Sens aveugles', 'Sentidos de Ciego', 'Sentido Cego'],
  blindsense: ['Blindsense', 'Blindgespür', 'Perception aveugle', 'Sentir sin ver', 'Sentido Cego'],
  bloodSense: ['Blood Sense', 'Blutgespür', 'Perception du sang', 'Percepción de Sangre', 'Percepção do Sangue'],
  detectEvilAndGood: [
    'Detect Evil and Good',
    'Gutes und Böses entdecken',
    'Détection du mal et du bien',
    'Detectar el Bien y el Mal',
    ['Detectar o Bem e', [' o', ''], ' Mal'],
  ],
  detectMagic: ['Detect Magic', 'Magie entdecken', 'Détection de la magie', 'Detectar Magia'],
  detectPoisonAndDisease: [
    'Detect Poison and Disease',
    'Gift und Krankheit entdecken',
    'Détection du poison et des maladies',
    'Detectar Venenos y Enfermedades',
    'Detectar Veneno e Doença',
  ],
  detectThoughts: [
    'Detect Thoughts',
    'Gedanken wahrnehmen',
    'Détection des pensées',
    'Detectar Pensamientos',
    'Detectar Pensamentos',
  ],
  divineSense: ['Divine Sense', 'Göttliches Gespür', 'Perception divine', 'Sentidos Divinos', 'Sentido Divino'],
  echolocation: ['Echolocation', 'Echolot', 'Écholocalisation', 'Écholocation', 'Ecolocalización', 'Ecolocalização'],
  etherealSight: [
    'Ethereal Sight',
    'Ätherische Sicht',
    [['Vision', 'Vue'], ' éthérée'],
    'Visión Etérea',
    'Visão Etérea',
  ],
  etherealness: ['Etherealness', 'Körperlosigkeit', 'Forme éthérée', 'Excursión Etérea', 'Forma Etérea'],
  eyesOfTheGrave: [
    'Eyes of the Grave',
    'Grabesblick',
    'Œil de la tombe',
    'Ojos de la Tumba',
    'Olhos da Sepultura',
  ],
  hollowOne: [
    [['Supernatural Gift'], ['s', ''], ': Hollow One'],
    'Hollow One',
    'Leerwandler',
    'Celui-qui-est-creux',
    'Aquel que está vacío',
    [['Dom Sobrenatural', 'Dons Sobrenaturais'], ': ', ['Oco', 'Hollow One']],
    'Oco',
  ],
  invocationDevilsSight: [
    [['Eldritch ', ''], 'Invocation', ['s', ''], ': Devil', ["'", '’'], 's Sight'],
    ['Eldritch Adept: Devil', ["'", '’'], 's Sight'],
    ['Devil', ["'", '’'], 's Sight'],
    [['Schauerliche ', ''], 'Anrufung', ['en', ''], ': Teufelssicht'],
    'Schauerlicher Adept: Teufelssicht',
    'Teufelssicht',
    [['Vision', 'Vue'], ' ', ['de', 'du'], ' diable'],
    'Vista del Diablo',
    ['Invocação', [' Mística', ''], ': ', ['Visão do Diabo', 'Visão Diabólica']],
    ['Invocações', [' Místicas', ''], ': ', ['Visão do Diabo', 'Visão Diabólica']],
    ['Adepto Místico: ', ['Visão do Diabo', 'Visão Diabólica']],
    'Visão do Diabo',
    'Visão Diabólica',
  ],
  invocationGhostlyGaze: [
    [['Eldritch ', ''], 'Invocation', ['s', ''], ': Ghostly Gaze'],
    'Eldritch Adept: Ghostly Gaze',
    'Ghostly Gaze',
    'Geisterhafter Blick',
    'Regard fantomatique',
    'Mirada Fantasmal',
    ['Invocação', [' Mística', ''], ': Olhar Fantasmagórico'],
    'Olhar Fantasmagórico',
  ],
  invocationWitchSight: [
    [['Eldritch ', ''], 'Invocation', ['s', ''], ': Witch Sight'],
    'Eldritch Adept: Witch Sight',
    'Witch Sight',
    'Hexensicht',
    [['Vision', 'Vue'], ' ', ['de sorcier', 'sorcière']],
    'Visión Bruja',
    'Visão da Bruxa',
  ],
  lifeSense: ['Life Sense', 'Lebensgespür', 'Perception de la vie', 'Percepción de la Vida', 'Percepção da Vida'],
  magicAwareness: ['Magic Awareness', 'Magische Wahrnehmung', 'Conscience magique', 'Conciencia Mágica', 'Percepção Mágica'],
  mindBlank: ['Mind Blank', 'Mind Blanked', 'Gedankenleere', 'Esprit impénétrable', 'Mente en Blanco', 'Limpar a Mente'],
  nondetection: ['Nondetection', 'Hidden from Divination', 'Unauffindbarkeit', 'Antidétection', 'Indetectable', 'Indetectável'],
  seeInvisibility: [
    'See Invisibility',
    'Unsichtbares sehen',
    ['Détection de l', ["'", '’'], 'invisibilité'],
    'Ver Invisibilidad',
    'Ver o Invisível',
  ],
  senseMagic: ['Sense Magic', 'Magie spüren', [['Détection', 'Perception'], ' de la magie'], 'Sentir Magia'],
  sequester: ['Sequester', 'Sequestered', 'Verbergen', 'Dissimulation suprême', 'Recluir', 'Refugiar'],
  shapechanger: ['Shapechanger', 'Gestaltwandler', 'Métamorphe', 'Cambiaformas', 'Metamorfo'],
  theThirdEyeEtherealSight: [
    'The Third Eye: Ethereal Sight',
    'Das dritte Auge: Ätherische Sicht',
    'O Terceiro Olho: Visão Etérea',
  ],
  theThirdEyeSeeInvisibility: [
    'The Third Eye: See Invisibility',
    'Das dritte Auge: Unsichtbares sehen',
    'O Terceiro Olho: Ver o Invisível',
  ],
  thermalVision: ['Thermal Vision', 'Wärmesicht', 'Vision thermique', 'Visión Térmica', 'Visão térmica'],
  umbralSight: ['Umbral Sight', 'Düstersicht', 'Vision des ombres', 'Visión en la Umbra', 'Visão Umbral'],
};

const ALL_MATCHER = new NameMatcher(DATABASE);

function upgradeRange(map: DetectionModeRangeMap, id: DetectionModeId, range: number | undefined): void {
  if (range === undefined || range <= 0) return;
  const cur = map[id];
  map[id] = cur !== undefined ? Math.max(cur, range) : range;
}

export interface ActorVisionFeatureInput {
  readonly name: string;
  readonly description?: string | undefined;
}

export interface ActorVisionDerivationInput {
  readonly kind: 'character' | 'npc';
  readonly passivePerception?: number | undefined;
  readonly features?: readonly ActorVisionFeatureInput[] | undefined;
  readonly activeEffects?: readonly ActorVisionFeatureInput[] | undefined;
  readonly subtype?: string | undefined;
  readonly hasVisibleMagicItem?: boolean | undefined;
  readonly hasActiveSpellEffect?: boolean | undefined;
  readonly hasPoisonousAttack?: boolean | undefined;
  readonly speaksLanguageOrTelepathy?: boolean | undefined;
  readonly rulesVersion?: RulesVersion | undefined;
  /** Substitui a fórmula padrão de audição (ex.: `0` para desativar audição padrão). */
  readonly hearingRangeOverrideFeet?: number | undefined;
}

export interface DerivedActorVisionExtras {
  readonly detectionModes: DetectionModeRangeMap;
  readonly statuses: Set<VisionStatus>;
  readonly unconstrainedRadiusFeet: number;
}

/**
 * Deriva modos de detecção e status especiais adicionais de um ator (1-para-1 com `vision-5e/scripts/actor.mjs`).
 */
export function deriveActorVision5eExtras(input: ActorVisionDerivationInput): DerivedActorVisionExtras {
  const rulesVersion: RulesVersion = input.rulesVersion ?? '2024';
  const detectionModes: DetectionModeRangeMap = {};
  const statuses = new Set<VisionStatus>();
  let unconstrainedRadiusFeet = 0;

  // Audição padrão: 15 + 2.5 * (Passive Perception - 10) pés.
  if (input.hearingRangeOverrideFeet !== undefined) {
    upgradeRange(detectionModes, 'hearing', input.hearingRangeOverrideFeet);
  } else if (input.passivePerception !== undefined) {
    upgradeRange(detectionModes, 'hearing', defaultHearingRangeFeet(input.passivePerception));
  }

  if (input.hasVisibleMagicItem || input.hasActiveSpellEffect) {
    statuses.add('magical');
  }
  if (input.hasPoisonousAttack) {
    statuses.add('poisonous');
  }
  if (input.speaksLanguageOrTelepathy) {
    statuses.add('thinking');
  }
  if (rulesVersion === 'legacy' && input.subtype && SHAPECHANGER_SUBTYPE_RE.test(input.subtype)) {
    statuses.add('shapechanger');
  }

  for (const feat of input.features ?? []) {
    const id = ALL_MATCHER.match(feat.name);
    if (!id) continue;
    if (input.kind === 'character') {
      switch (id) {
        case 'hollowOne':
          statuses.add('revenance');
          break;
        case 'invocationDevilsSight':
          upgradeRange(detectionModes, 'devilsSight', 120);
          break;
        case 'thermalVision':
          upgradeRange(detectionModes, 'thermalVision', 60);
          break;
        case 'umbralSight':
          statuses.add('umbralSight');
          break;
        case 'blindsense':
          if (rulesVersion === 'legacy') upgradeRange(detectionModes, 'blindsense', 10);
          break;
        case 'invocationWitchSight':
          if (rulesVersion === 'legacy') upgradeRange(detectionModes, 'witchSight', 30);
          break;
        case 'theThirdEyeEtherealSight':
          if (rulesVersion === 'legacy') upgradeRange(detectionModes, 'etherealSight', 60);
          break;
        case 'theThirdEyeSeeInvisibility':
          if (rulesVersion === 'legacy') upgradeRange(detectionModes, 'seeInvisibility', 10);
          break;
      }
    } else {
      switch (id) {
        case 'blindSenses':
          statuses.add('blindSenses');
          break;
        case 'bloodSense':
          upgradeRange(detectionModes, 'bloodSense', extractRangeFeetFromDescription(feat.description, 60));
          break;
        case 'echolocation':
          statuses.add('echolocation');
          break;
        case 'invocationDevilsSight':
          statuses.add('devilsSight');
          break;
        case 'etherealness':
          if (feat.description && MATERIAL_PLANE_VISIBLE_RE.test(feat.description.replace(/<[^>]*>/g, ' '))) {
            statuses.add('material');
          }
          break;
        case 'etherealSight':
          upgradeRange(detectionModes, 'etherealSight', extractRangeFeetFromDescription(feat.description, 60));
          break;
        case 'lifeSense':
          upgradeRange(detectionModes, 'lifeSense', extractRangeFeetFromDescription(feat.description, 60));
          break;
        case 'senseMagic':
          upgradeRange(detectionModes, 'detectMagic', extractRangeFeetFromDescription(feat.description, 120));
          break;
        case 'thermalVision':
          upgradeRange(detectionModes, 'thermalVision', 60);
          break;
        case 'shapechanger':
          if (rulesVersion === 'legacy') statuses.add('shapechanger');
          break;
      }
    }
  }

  for (const eff of input.activeEffects ?? []) {
    const id = ALL_MATCHER.match(eff.name);
    if (!id) continue;
    switch (id) {
      case 'detectEvilAndGood':
        upgradeRange(detectionModes, 'detectEvilAndGood', 30);
        break;
      case 'detectMagic':
        upgradeRange(detectionModes, 'detectMagic', 30);
        break;
      case 'detectPoisonAndDisease':
        upgradeRange(detectionModes, 'detectPoisonAndDisease', 30);
        break;
      case 'detectThoughts':
        upgradeRange(detectionModes, 'detectThoughts', 30);
        break;
      case 'divineSense':
        if (input.kind === 'character') upgradeRange(detectionModes, 'divineSense', 60);
        break;
      case 'eyesOfTheGrave':
        if (input.kind === 'character') upgradeRange(detectionModes, 'eyesOfTheGrave', 60);
        break;
      case 'invocationGhostlyGaze':
        if (input.kind === 'character') {
          upgradeRange(detectionModes, 'basicSight', 30);
          statuses.add('ghostlyGaze');
          unconstrainedRadiusFeet = Math.max(unconstrainedRadiusFeet, 30);
        }
        break;
      case 'magicAwareness':
        if (input.kind === 'character') upgradeRange(detectionModes, 'detectMagic', 60);
        break;
      case 'mindBlank':
        statuses.add('mindBlank');
        break;
      case 'nondetection':
      case 'sequester':
        statuses.add('nondetection');
        break;
      case 'seeInvisibility':
        upgradeRange(detectionModes, 'seeInvisibility', Infinity);
        break;
    }
  }

  return { detectionModes, statuses, unconstrainedRadiusFeet };
}
