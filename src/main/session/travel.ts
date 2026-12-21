import { modifierDiceFields, recordedSheetDiceTerms } from './d20-playback';
import { recordedDiceTerms } from './damage-playback';
import {
  type DeclaredRoll,
  exertionPerHour,
  extendedTravelDcs,
  MAX_TRAVEL_HOURS,
  maxTravelPace,
  PACE_NAME,
  TERRAIN_NAME,
  rollD20,
  rollDice,
  sheetD20,
  type Skill,
  TRAVEL_CHECK,
  TRAVEL_DAY_HOURS,
  type TravelMode,
  travelMiles,
  travelPaceCheck,
  travelPaceOf,
  travelSetupProblem,
  travelTerrain,
} from 'rules-engine';
import type { ChatEntry, IntentData, PatchOp, Role, SessionTravel, Token } from '../../shared/protocol';
import { rollSaves } from './attacks';
import { characterToken } from './afflictions';
import { type SessionContext, violation } from './context';
import { gainExhaustion } from './hazards';
import { ConditionLedger } from './spell-effects';
import { requireReadyVehicle } from './vehicles';

/**
 * Viagem (nota 0134): o mestre escolhe a etapa (o terreno, o modo, a
 * estrada, quem viaja) e o Host confere o ritmo máximo, conta as horas e as
 * milhas do dia, rola as salvaguardas da viagem estendida, a distância do
 * encontro e os testes do terreno. O ritmo vale nos testes de perícia de quem
 * viaja. Funções do executor da sessão.
 */

type Entry = Extract<ChatEntry, { kind: 'travel' }>;

const SKILL_NAME: Partial<Record<Skill, string>> = { survival: 'Sobrevivência', perception: 'Percepção', stealth: 'Furtividade' };
const CHECK_NAME = { forage: 'Forragear', navigate: 'Navegar', search: 'Buscar' } as const;

const miles = (n: number): string => `${Number.isInteger(n) ? n : n.toFixed(1).replace('.', ',')} milha${n === 1 ? '' : 's'}`;

function modeLabel(mode: TravelMode): string {
  switch (mode.kind) {
    case 'pace':
      return `ritmo ${PACE_NAME[mode.pace]}`;
    case 'speed':
      return `${mode.speed} ft de deslocamento, ritmo ${PACE_NAME[mode.pace]}`;
    case 'vessel':
      return `${mode.name} (${String(mode.mph).replace('.', ',')} mph)`;
  }
}

function label(travel: SessionTravel): string {
  return `${TERRAIN_NAME[travel.terrainId] ?? travelTerrain(travel.terrainId)?.name ?? travel.terrainId}, ${modeLabel(travel.mode)}`.slice(0, 100);
}

function entry(ctx: SessionContext, playerId: string, travel: SessionTravel, event: Entry['event'], notes: readonly string[], detail: Pick<Entry, 'checks' | 'encounterRoll'> = {}): PatchOp {
  return ctx.appendChat({
    kind: 'travel',
    ...ctx.entryBase(playerId),
    event,
    label: label(travel),
    notes: notes.slice(0, 50).map((n) => n.slice(0, 200)),
    ...detail,
  });
}

function current(ctx: SessionContext): SessionTravel {
  const travel = ctx.current.travel;
  if (!travel) throw violation('Nenhuma viagem em andamento');
  return travel;
}

/** O que muda nos testes de perícia de quem viaja neste ritmo. */
function paceNote(mode: TravelMode): string | undefined {
  const pace = travelPaceOf(mode);
  if (pace === 'fast') return 'Desvantagem em Percepção, Sobrevivência e Furtividade';
  if (pace === 'normal') return 'Desvantagem em Furtividade';
  if (pace === 'slow') return 'Vantagem em Percepção e Sobrevivência';
  return undefined;
}

/** Começa, muda ou acaba a viagem (só o mestre). Mudar a etapa mantém o dia corrente. */
export function setTravel(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'travel.set'>): PatchOp[] {
  ctx.requireGm(role);
  const before = ctx.current.travel;
  if (data.travel === null) {
    if (!before) throw violation('Nenhuma viagem em andamento');
    return [{ op: 'replace', path: '/travel', value: null }, entry(ctx, playerId, before, 'ended', [`Hoje: ${before.hours} hora(s), ${miles(travelMiles(before.mode, before.hours, before.gallopHours))}`])];
  }
  const { mode: choice, characterIds, vehicleId, ...setup } = data.travel;
  if (vehicleId !== undefined && choice.kind !== 'vessel') throw violation('Escolha um navio para vincular o veículo');
  let mode: TravelMode;
  if (choice.kind === 'vessel') {
    const item = ctx.deps.item(choice.itemId);
    if (item?.kind !== 'gear' || !item.vehicle) throw violation('Este item não é um navio do equipamento');
    const vehicle = vehicleId === undefined ? undefined : requireReadyVehicle(ctx, vehicleId, characterIds);
    if (vehicle && vehicle.itemId !== item.id) throw violation('Modelo de navio não corresponde ao veículo cadastrado');
    mode = { kind: 'vessel', itemId: item.id, name: vehicle?.name ?? item.name.slice(0, 100), mph: vehicle?.speedMph ?? item.vehicle.speedMph };
  } else {
    mode = choice;
  }
  const problem = travelSetupProblem({ ...setup, mode });
  if (problem !== undefined) throw violation(problem);
  for (const id of characterIds) if (!ctx.current.characters[id]) throw violation('Personagem não encontrado');
  // Com outro modo, as horas de galope do dia deixam de valer.
  const travel: SessionTravel = {
    ...setup,
    mode,
    characterIds: [...new Set(characterIds)],
    ...(vehicleId === undefined ? {} : { vehicleId }),
    hours: before?.hours ?? 0,
    exertion: before?.exertion ?? 0,
    gallopHours: before && before.mode.kind === 'pace' && mode.kind === 'pace' ? before.gallopHours : 0,
  };
  const max = maxTravelPace(travel);
  const notes = [
    ...(mode.kind === 'vessel' ? [] : [`Ritmo máximo: ${max ? PACE_NAME[max] : '—'}`]),
    `Num dia de ${TRAVEL_DAY_HOURS} horas: ${miles(travelMiles(mode, TRAVEL_DAY_HOURS))}`,
    ...(paceNote(mode) ? [`Nos testes de quem viaja: ${paceNote(mode) ?? ''}`] : []),
    ...(travel.highAltitude && mode.kind !== 'vessel' ? ['Grande altitude: cada hora conta como 2 para a viagem estendida'] : []),
    `Viajantes: ${travel.characterIds.map((id) => ctx.current.characters[id]?.name ?? '?').join(', ')}`,
  ];
  return [{ op: 'replace', path: '/travel', value: travel }, entry(ctx, playerId, travel, before ? 'changed' : 'started', notes)];
}

/**
 * Passam horas de viagem (só o mestre). Depois da 8ª hora contada, uma por
 * vez: cada uma pede a salvaguarda de CON de quem viaja (CD 10 + as horas
 * passadas de 8; em grande altitude a hora conta 2), e a falha dá Exaustão.
 * No navio, a tripulação conduz: sem salvaguardas.
 */
export function advanceTravel(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'travel.advance'>): PatchOp[] {
  ctx.requireGm(role);
  const travel = current(ctx);
  if (travel.vehicleId !== undefined) requireReadyVehicle(ctx, travel.vehicleId, travel.characterIds);
  const hours = travel.hours + data.hours;
  if (hours > MAX_TRAVEL_HOURS) throw violation(`O dia tem ${MAX_TRAVEL_HOURS} horas: use o "Amanhecer" para começar outro`);
  if (data.gallop && (travel.mode.kind !== 'pace' || data.hours !== 1)) throw violation('O galope dobra uma hora de viagem no ritmo, montados');
  const exertion = travel.mode.kind === 'vessel' ? travel.exertion : travel.exertion + exertionPerHour(travel.highAltitude) * data.hours;
  const dcs = extendedTravelDcs(travel.exertion, exertion);
  if (dcs.length > 0 && data.hours > 1) throw violation(`Depois de ${TRAVEL_DAY_HOURS} horas, avance uma hora por vez: cada uma pede salvaguarda`);
  const gallopHours = travel.gallopHours + (data.gallop ? 1 : 0);
  const next: SessionTravel = { ...travel, hours, exertion: Math.min(exertion, 2 * MAX_TRAVEL_HOURS), gallopHours };
  const before = travelMiles(travel.mode, travel.hours, travel.gallopHours);
  const after = travelMiles(next.mode, hours, gallopHours);
  const notes = [`+${data.hours} hora(s)${data.gallop ? ' a galope' : ''}: ${miles(Math.round((after - before) * 10) / 10)}; hoje, ${hours} hora(s) e ${miles(after)}`];
  if (data.gallop) notes.push('As montarias precisam de um descanso curto ou longo antes de galopar de novo');
  if (travel.highAltitude && travel.mode.kind !== 'vessel') notes.push(`Grande altitude: ${exertion} hora(s) contadas para a viagem estendida`);
  const ops: PatchOp[] = [{ op: 'replace', path: '/travel', value: next }];
  const saveOps: PatchOp[] = [];
  if (dcs.length > 0) {
    const tokens: Token[] = [];
    for (const id of travel.characterIds) {
      const character = ctx.current.characters[id];
      if (!character) continue;
      const token = characterToken(ctx, id);
      if (token) tokens.push(token);
      else notes.push(`${character.name}: sem token na mesa, a salvaguarda fica com o mestre`);
    }
    const ledger = new ConditionLedger(ctx);
    for (const dc of dcs) {
      notes.push(`Viagem estendida: CON CD ${dc}, a falha dá 1 nível de Exaustão`);
      if (tokens.length === 0) continue;
      const name = 'Viagem estendida';
      const saves = rollSaves(ctx, playerId, {
        actorName: name,
        effect: { name, ability: 'con', dc, damage: [], onSuccess: 'none', conditions: [] },
        targets: [...tokens],
        against: undefined,
        visibility: 'public',
        pending: { exhaustion: { label: name } },
      });
      saveOps.push(...saves.ops);
      for (const target of saves.failed) saveOps.push(...gainExhaustion(ctx, playerId, ledger, target, undefined, name).ops);
    }
  }
  return [...ops, entry(ctx, playerId, next, 'advanced', notes), ...saveOps];
}

/** A distância do encontro ou um teste do terreno dos marcados (sem eles, todo o grupo), contra a CD do terreno e com o ritmo. */
export function rollTravel(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'travel.roll'>): PatchOp[] {
  ctx.requireGm(role);
  const travel = current(ctx);
  const terrain = travelTerrain(travel.terrainId);
  if (!terrain) throw violation('Terreno desconhecido');
  if (data.roll === 'encounter') {
    const roll = rollDice(terrain.encounterDistance, ctx.deps.rng);
    return [entry(ctx, playerId, travel, 'encounter',
      [`Distância do encontro: ${terrain.encounterDistance} × 10 ft = [${roll.rolls.map((r) => r.value).join(', ')}] × 10 = ${roll.total * 10} ft`],
      { encounterRoll: { rolls: roll.rolls, total: roll.total, ...recordedDiceTerms(roll.expression, roll.rolls) } },
    )];
  }
  const check = TRAVEL_CHECK[data.roll];
  const dc = check.dc(terrain);
  const ids = data.characterIds ?? travel.characterIds;
  const checks: NonNullable<Entry['checks']> = [];
  const notes = [`${CHECK_NAME[data.roll]}: Sabedoria (${SKILL_NAME[check.skill] ?? check.skill}) CD ${dc}`];
  for (const id of [...new Set(ids)]) {
    const character = ctx.current.characters[id];
    if (!character) throw violation('Personagem não encontrado');
    const sheet = ctx.deps.characterSheet(character);
    const d20 = sheet && sheetD20(sheet, { kind: 'skill', skill: check.skill }, travelDeclared(ctx, id, check.skill));
    if (!d20) continue;
    const result = rollD20({ ...d20.input, dc }, ctx.deps.rng);
    checks.push({ characterId: id, characterName: character.name, skill: check.skill, dice: result.dice.slice(0, 3), natural: result.natural,
      ...modifierDiceFields(result.steps), ...recordedSheetDiceTerms(result, d20.input.mode), total: result.total, dc, success: result.success === true, mode: d20.input.mode });
  }
  const pace = travelPaceOf(travel.mode);
  const effect = pace ? travelPaceCheck(pace, check.skill) : undefined;
  if (pace && effect?.advantage) notes.push(`Ritmo ${PACE_NAME[pace]}: Vantagem`);
  if (pace && effect?.disadvantage) notes.push(`Ritmo ${PACE_NAME[pace]}: Desvantagem`);
  return [entry(ctx, playerId, travel, 'check', notes, { checks })];
}

/** O ritmo da viagem num teste de perícia de quem viaja, como circunstância com nome. */
export function travelDeclared(ctx: SessionContext, characterId: string, skill: Skill): DeclaredRoll {
  const travel = ctx.current.travel;
  const pace = travel && travel.characterIds.includes(characterId) ? travelPaceOf(travel.mode) : undefined;
  if (!pace) return {};
  const effect = travelPaceCheck(pace, skill);
  const source = `Ritmo ${PACE_NAME[pace]} da viagem`;
  return { circumstances: { ...(effect.advantage ? { advantage: [source] } : {}), ...(effect.disadvantage ? { disadvantage: [source] } : {}) } };
}

/** No "Amanhecer", começa outro dia de viagem: as horas, as contadas e as de galope voltam a 0. */
export function travelAtDawn(ctx: SessionContext): PatchOp[] {
  const travel = ctx.current.travel;
  if (!travel || (travel.hours === 0 && travel.exertion === 0 && travel.gallopHours === 0)) return [];
  return [{ op: 'replace', path: '/travel', value: { ...travel, hours: 0, exertion: 0, gallopHours: 0 } }];
}

/** Tira o personagem removido da viagem; o último a sair acaba com ela. */
export function leaveTravel(ctx: SessionContext, characterId: string): PatchOp[] {
  const travel = ctx.current.travel;
  if (!travel?.characterIds.includes(characterId)) return [];
  const characterIds = travel.characterIds.filter((id) => id !== characterId);
  return [{ op: 'replace', path: '/travel', value: characterIds.length > 0 ? { ...travel, characterIds } : null }];
}
