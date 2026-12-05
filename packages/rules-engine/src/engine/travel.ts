import type { Skill } from '../schemas/common';
import { type TravelData, TravelDataSchema, type TravelMode, type TravelPace, type TravelSetup, type TravelTerrain } from '../schemas/travel';
import data from '../srd/data/travel.json';

/**
 * Viagem (SRD 5.2.1, pp. 12 e 192; nota 0134): o ritmo máximo do terreno, a
 * distância do dia, as salvaguardas da viagem estendida e o efeito do ritmo
 * nos testes. Sem o compêndio: a tela importa daqui (`rules-engine/travel`).
 */

export const TRAVEL: TravelData = TravelDataSchema.parse(data);

/** As horas de um dia de viagem: depois delas, a viagem estendida pede salvaguarda. */
export const TRAVEL_DAY_HOURS = 8;
/** Um navio viaja até 24 horas por dia, com tripulação para isso. */
export const MAX_TRAVEL_HOURS = 24;

const ORDER: readonly TravelPace[] = ['slow', 'normal', 'fast'];

export function travelTerrain(id: string): TravelTerrain | undefined {
  return TRAVEL.terrains.find((t) => t.id === id);
}

function paceRow(pace: TravelPace): TravelData['paces'][number] {
  const row = TRAVEL.paces.find((p) => p.pace === pace);
  if (!row) throw new Error(`ritmo sem linha: ${pace}`);
  return row;
}

/**
 * O ritmo mais rápido permitido: com alguém lento, só Lento; voando, Rápido
 * em qualquer terreno; senão, o do terreno (no Ártico, Rápido só com
 * equipamento), um passo acima com estrada boa. Na água sem voar, `null`: a
 * distância é a do navio.
 */
export function maxTravelPace(setup: Pick<TravelSetup, 'terrainId' | 'road' | 'flying' | 'slower' | 'gear'>): TravelPace | null {
  if (setup.slower) return 'slow';
  if (setup.flying) return 'fast';
  const terrain = travelTerrain(setup.terrainId);
  if (!terrain || terrain.maxPace === 'special') return null;
  let pace: TravelPace = terrain.maxPace === 'fast' && terrain.fastNeedsEquipment && !setup.gear ? 'normal' : terrain.maxPace;
  if (setup.road) pace = ORDER[Math.min(ORDER.length - 1, ORDER.indexOf(pace) + 1)] ?? pace;
  return pace;
}

/** O ritmo cabe no máximo do terreno (no navio não há ritmo). Devolve o motivo quando não cabe. */
export function travelSetupProblem(setup: TravelSetup): string | undefined {
  const terrain = travelTerrain(setup.terrainId);
  if (!terrain) return 'Terreno desconhecido';
  if (setup.mode.kind === 'vessel') return undefined;
  const max = maxTravelPace(setup);
  if (max === null) return 'Na água, a viagem é pelo navio (ou voando)';
  if (ORDER.indexOf(setup.mode.pace) > ORDER.indexOf(max)) return `O ritmo máximo aqui é ${PACE_NAME[max]}`;
  return undefined;
}

export const PACE_NAME: Record<TravelPace, string> = { fast: 'Rápido', normal: 'Normal', slow: 'Lento' };

/** O nome do terreno em pt-BR, para a tela e o chat. */
export const TERRAIN_NAME: Record<string, string> = {
  arctic: 'Ártico',
  coastal: 'Litoral',
  desert: 'Deserto',
  forest: 'Floresta',
  grassland: 'Campos',
  hill: 'Colinas',
  mountain: 'Montanhas',
  swamp: 'Pântano',
  underdark: 'Subterrâneo',
  urban: 'Cidade',
  waterborne: 'Na água',
};

/**
 * As milhas depois de `hours` horas de viagem.
 * - No ritmo: cada dia de 8 horas pela coluna "Dia" da tabela; as outras horas pela coluna "Hora".
 *   Cada hora de galope (montados) dobra a distância daquela hora.
 * - No deslocamento especial: Speed ÷ 10 milhas por hora; Rápido × 1⅓ e Lento × 2/3, para baixo.
 * - No navio: a velocidade do navio vezes as horas.
 */
export function travelMiles(mode: TravelMode, hours: number, gallopHours = 0): number {
  const h = Math.max(0, Math.trunc(hours));
  switch (mode.kind) {
    case 'pace': {
      const row = paceRow(mode.pace);
      const days = Math.floor(h / TRAVEL_DAY_HOURS);
      return days * row.perDayMiles + (h - days * TRAVEL_DAY_HOURS) * row.perHourMiles + Math.min(gallopHours, h) * row.perHourMiles;
    }
    case 'speed': {
      const normal = (mode.speed / 10) * h;
      if (mode.pace === 'fast') return Math.floor((normal * 4) / 3);
      if (mode.pace === 'slow') return Math.floor((normal * 2) / 3);
      return Math.floor(normal);
    }
    case 'vessel':
      return Math.round(mode.mph * h * 10) / 10;
  }
}

/** Quanto uma hora conta para a viagem estendida: 2 em grande altitude. */
export function exertionPerHour(highAltitude: boolean): number {
  return highAltitude ? 2 : 1;
}

/**
 * As CDs das salvaguardas de Constituição da viagem estendida ao passar de
 * `before` para `after` horas contadas: uma no fim de cada hora depois da 8ª,
 * CD 10 + as horas passadas de 8. No navio não há (a tripulação conduz).
 */
export function extendedTravelDcs(before: number, after: number): number[] {
  const dcs: number[] = [];
  for (let hour = Math.max(before + 1, TRAVEL_DAY_HOURS + 1); hour <= after; hour++) dcs.push(10 + (hour - TRAVEL_DAY_HOURS));
  return dcs;
}

/** O efeito do ritmo num teste de perícia de quem viaja. */
export function travelPaceCheck(pace: TravelPace, skill: Skill): { advantage: boolean; disadvantage: boolean } {
  const row = paceRow(pace);
  return { advantage: row.advantage.includes(skill), disadvantage: row.disadvantage.includes(skill) };
}

/** O ritmo de quem viaja, para os testes (no navio, nenhum). */
export function travelPaceOf(mode: TravelMode): TravelPace | undefined {
  return mode.kind === 'vessel' ? undefined : mode.pace;
}

export type TravelCheck = 'forage' | 'navigate' | 'search';

/**
 * Os testes da tabela de terreno. O SRD só dá as CDs; a perícia é a da
 * descrição do Sobrevivência (forragear, achar trilha) e a do Percepção (buscar).
 */
export const TRAVEL_CHECK: Record<TravelCheck, { skill: Skill; dc: (t: TravelTerrain) => number }> = {
  forage: { skill: 'survival', dc: (t) => t.foragingDc },
  navigate: { skill: 'survival', dc: (t) => t.navigationDc },
  search: { skill: 'perception', dc: (t) => t.searchDc },
};
