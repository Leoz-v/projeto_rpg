/**
 * Ordem de turnos do combate (SRD 5.2.1, "Initiative" e "Combat"): os
 * combatentes agem em ordem decrescente de iniciativa, uma rodada depois da
 * outra. No empate, o SRD deixa a ordem com o mestre; o motor propõe o maior
 * modificador primeiro e, persistindo, a ordem de entrada (o mestre ajusta
 * com um override da iniciativa).
 */

export interface InitiativeOrder {
  initiative: number;
  /** Modificador da iniciativa, para o desempate. */
  modifier: number;
}

/** Ordena por iniciativa (maior primeiro), depois pelo modificador; estável no empate total. */
export function sortByInitiative<T extends InitiativeOrder>(combatants: readonly T[]): T[] {
  return [...combatants].sort((a, b) => b.initiative - a.initiative || b.modifier - a.modifier);
}

export interface FollowerOrder extends InitiativeOrder {
  tokenId: string;
  /** Age logo depois deste combatente, na mesma iniciativa (a criatura invocada; nota 0119). */
  follows?: string | undefined;
}

/**
 * A ordem com quem age depois de outro (nota 0119): os demais pela
 * iniciativa e, logo depois de cada um, quem o segue, na ordem de entrada.
 * Quem segue alguém que não está no combate entra pela própria iniciativa.
 */
export function sortWithFollowers<T extends FollowerOrder>(combatants: readonly T[]): T[] {
  const present = new Set(combatants.map((c) => c.tokenId));
  const leads = sortByInitiative(combatants.filter((c) => c.follows === undefined || c.follows === c.tokenId || !present.has(c.follows)));
  const out: T[] = [];
  const placed = new Set<string>();
  const place = (c: T): void => {
    if (placed.has(c.tokenId)) return;
    placed.add(c.tokenId);
    out.push(c);
    for (const f of combatants) if (f.follows === c.tokenId) place(f);
  };
  for (const c of leads) place(c);
  // Um ciclo (A segue B, B segue A) não tem por onde entrar: vai no fim, pela iniciativa.
  for (const c of sortByInitiative(combatants)) place(c);
  return out;
}

export interface TurnPosition {
  round: number;
  /** Índice do combatente da vez. */
  turn: number;
}

/** A vez seguinte: depois do último, a próxima rodada começa no primeiro. */
export function nextTurn(position: TurnPosition, count: number): TurnPosition & { newRound: boolean } {
  if (position.turn + 1 < count) return { round: position.round, turn: position.turn + 1, newRound: false };
  return { round: position.round + 1, turn: 0, newRound: true };
}

/** A vez anterior (desfazer um `nextTurn`); no primeiro da rodada 1, fica onde está. */
export function previousTurn(position: TurnPosition, count: number): TurnPosition {
  if (position.turn > 0) return { round: position.round, turn: position.turn - 1 };
  if (position.round > 1) return { round: position.round - 1, turn: Math.max(0, count - 1) };
  return position;
}

/**
 * A vez depois de tirar o combatente `removed` da ordem: quem estava na vez
 * continua; se foi ele quem saiu, a vez passa ao seguinte (e, se era o último,
 * a próxima rodada começa). `undefined` quando não sobra ninguém.
 */
export function turnAfterRemoval(position: TurnPosition, removed: number, count: number): (TurnPosition & { newRound: boolean }) | undefined {
  const remaining = count - 1;
  if (remaining <= 0) return undefined;
  if (removed < position.turn) return { round: position.round, turn: position.turn - 1, newRound: false };
  if (removed > position.turn) return { round: position.round, turn: position.turn, newRound: false };
  // Saiu quem estava na vez: o seguinte ocupa o mesmo índice.
  if (position.turn < remaining) return { round: position.round, turn: position.turn, newRound: false };
  return { round: position.round + 1, turn: 0, newRound: true };
}

// --- Durações ligadas aos turnos ------------------------------------------

/** Início ou fim de um turno. */
export type TurnEdge = 'turn_start' | 'turn_end';

/** Até quando vale: o início ou o fim do turno de um combatente, numa rodada. */
export interface TurnExpiry {
  at: TurnEdge;
  tokenId: string;
  round: number;
}

/**
 * Rodada do próximo turno do combatente de índice `index`: o primeiro turno
 * dele que começa depois de agora. Na vez dele, é o da rodada seguinte
 * ("until the end of your next turn").
 */
export function nextTurnRound(position: TurnPosition, index: number): number {
  return index > position.turn ? position.round : position.round + 1;
}

/** A duração termina neste momento (o início ou o fim de um turno, numa rodada)? */
export function expiresAt(until: TurnExpiry, event: TurnExpiry): boolean {
  return until.at === event.at && until.tokenId === event.tokenId && event.round >= until.round;
}
