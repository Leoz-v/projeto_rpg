import { formatLength } from '../../store/measurements';
import type {
  Ability,
  Condition,
  DamageType,
  Sense,
  SessionCharacter,
  SessionState,
  Size,
  Skill,
  TableCondition,
  VisionProfile,
} from './host-api';

/**
 * Self-contained pt-BR labels, D&D 5e (2024) constants, and pure helper functions
 * mirroring `projeto_rpg`'s renderer helpers without coupling to external paths.
 */

export const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export const SKILLS: readonly Skill[] = [
  'acrobatics',
  'animal_handling',
  'arcana',
  'athletics',
  'deception',
  'history',
  'insight',
  'intimidation',
  'investigation',
  'medicine',
  'nature',
  'perception',
  'performance',
  'persuasion',
  'religion',
  'sleight_of_hand',
  'stealth',
  'survival',
];

export const TABLE_CONDITIONS: readonly TableCondition[] = [
  'blinded',
  'charmed',
  'deafened',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
];

export const MAX_EXHAUSTION_LEVEL = 6;

export const ABILITY_LABEL: Record<Ability, { short: string; long: string }> = {
  str: { short: 'FOR', long: 'Força' },
  dex: { short: 'DES', long: 'Destreza' },
  con: { short: 'CON', long: 'Constituição' },
  int: { short: 'INT', long: 'Inteligência' },
  wis: { short: 'SAB', long: 'Sabedoria' },
  cha: { short: 'CAR', long: 'Carisma' },
};

export const SKILL_LABEL: Record<Skill, string> = {
  acrobatics: 'Acrobacia',
  animal_handling: 'Lidar com Animais',
  arcana: 'Arcanismo',
  athletics: 'Atletismo',
  deception: 'Enganação',
  history: 'História',
  insight: 'Intuição',
  intimidation: 'Intimidação',
  investigation: 'Investigação',
  medicine: 'Medicina',
  nature: 'Natureza',
  perception: 'Percepção',
  performance: 'Atuação',
  persuasion: 'Persuasão',
  religion: 'Religião',
  sleight_of_hand: 'Prestidigitação',
  stealth: 'Furtividade',
  survival: 'Sobrevivência',
};

export const DAMAGE_LABEL: Record<DamageType, string> = {
  acid: 'Ácido',
  bludgeoning: 'Concussão',
  cold: 'Frio',
  fire: 'Fogo',
  force: 'Energia',
  lightning: 'Elétrico',
  necrotic: 'Necrótico',
  piercing: 'Perfurante',
  poison: 'Veneno',
  psychic: 'Psíquico',
  radiant: 'Radiante',
  slashing: 'Cortante',
  thunder: 'Trovejante',
};

export const CONDITION_LABEL: Record<Condition, string> = {
  blinded: 'Cego',
  charmed: 'Enfeitiçado',
  deafened: 'Surdo',
  exhaustion: 'Exaustão',
  frightened: 'Amedrontado',
  grappled: 'Agarrado',
  incapacitated: 'Incapacitado',
  invisible: 'Invisível',
  paralyzed: 'Paralisado',
  petrified: 'Petrificado',
  poisoned: 'Envenenado',
  prone: 'Caído',
  restrained: 'Impedido',
  stunned: 'Atordoado',
  unconscious: 'Inconsciente',
};

export const SENSE_LABEL: Record<Sense, string> = {
  blindsight: 'Percepção às Cegas',
  darkvision: 'Visão no Escuro',
  tremorsense: 'Sentido Sísmico',
  truesight: 'Visão Verdadeira',
};

export const SIZE_LABEL: Record<Size, string> = {
  tiny: 'Miúdo',
  small: 'Pequeno',
  medium: 'Médio',
  large: 'Grande',
  huge: 'Enorme',
  gargantuan: 'Imenso',
};

const PROFICIENCY_LABEL: Record<string, string> = {
  simple: 'Armas simples',
  martial: 'Armas marciais',
  light: 'Armaduras leves',
  medium: 'Armaduras médias',
  heavy: 'Armaduras pesadas',
  shield: 'Escudos',
  shields: 'Escudos',
};

export function isTableCondition(value: string): value is TableCondition {
  return (TABLE_CONDITIONS as readonly string[]).includes(value);
}

export function humanizeId(id: string): string {
  const text = id.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function nameOf(id: string, names: Readonly<Record<string, string>>): string {
  return names[id] ?? PROFICIENCY_LABEL[id] ?? humanizeId(id);
}

export function signed(value: number): string {
  return value < 0 ? `−${-value}` : `+${value}`;
}

export function damageLabel(damageType: string): string {
  return (DAMAGE_LABEL as Record<string, string>)[damageType] ?? humanizeId(damageType);
}

export function conditionLabel(condition: string): string {
  return (CONDITION_LABEL as Record<string, string>)[condition] ?? humanizeId(condition);
}

export function senseLabel(sense: string): string {
  if (sense === 'normal') return 'Visão normal';
  if (sense === 'magical_darkness') return 'Visão em Escuridão Mágica';
  return (SENSE_LABEL as Record<string, string>)[sense] ?? humanizeId(sense);
}

export function sizeLabel(size: string): string {
  return (SIZE_LABEL as Record<string, string>)[size] ?? humanizeId(size);
}

/** Current HP derived from max HP and accumulated damage (never negative). */
export function currentHitPoints(hpMax: number, hp: SessionCharacter['hp']): number {
  return Math.max(0, hpMax - hp.damage);
}

/** Available hit dice per die size after subtracting spent dice. */
export function availableHitDice(
  hitDice: readonly { die: number; count: number }[],
  spent: Readonly<Partial<Record<string, number>>>,
): { die: number; count: number; available: number }[] {
  return hitDice.map(({ die, count }) => {
    const used = Math.max(0, spent[String(die)] ?? 0);
    return { die, count, available: Math.max(0, count - used) };
  });
}

/** Formats a `VisionProfile` into pt-BR summary lines. */
export function formatVisionSummary(profile: VisionProfile | undefined): string[] {
  if (!profile) return [];
  if (profile.blinded) {
    const out = ['Cego (sentidos visuais desativados)'];
    if (profile.blindsightFeet > 0) out.push(`Percepção às Cegas: ${formatLength(profile.blindsightFeet)}`);
    if (profile.tremorsenseFeet > 0) out.push(`Sentido Sísmico: ${formatLength(profile.tremorsenseFeet)}`);
    return out;
  }
  const lines: string[] = [
    profile.normalRangeFeet === null
      ? 'Visão normal: ilimitada (na luz)'
      : `Visão normal: ${formatLength(profile.normalRangeFeet)}`,
  ];
  if (profile.darkvisionFeet > 0) {
    lines.push(`Visão no Escuro: ${formatLength(profile.darkvisionFeet)} (P&B na escuridão)`);
  }
  if (profile.magicalDarknessVisionFeet > 0) {
    lines.push(`Escuridão mágica: ${formatLength(profile.magicalDarknessVisionFeet)}`);
  }
  if (profile.blindsightFeet > 0) {
    lines.push(`Percepção às Cegas: ${formatLength(profile.blindsightFeet)}`);
  }
  if (profile.tremorsenseFeet > 0) {
    lines.push(`Sentido Sísmico: ${formatLength(profile.tremorsenseFeet)}`);
  }
  if (profile.truesightFeet > 0) {
    lines.push(`Visão Verdadeira: ${formatLength(profile.truesightFeet)}`);
  }
  return lines;
}

/** Active combatant options for condition duration pickers. */
export function combatantOptions(
  state: Pick<SessionState, 'combat' | 'tokens'>,
): { tokenId: string; name: string }[] {
  return (state.combat?.combatants ?? []).map((c) => ({
    tokenId: c.tokenId,
    name: state.tokens[c.tokenId]?.name ?? 'Fora da visão',
  }));
}
