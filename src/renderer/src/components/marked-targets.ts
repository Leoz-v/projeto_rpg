import { useState } from 'react';
import { useTable } from '../store/table';
import { defaultSpellTargets } from './spell-target-defaults';

/**
 * O alvo marcado no mapa (nota 0122) é o alvo inicial de ataques, magias e
 * salvaguardas (nota 0310). Uma escolha no formulário vale até a próxima
 * marcação; limpar a marcação não apaga essa escolha.
 */

const NO_TARGETS: readonly string[] = [];

/** Estado de uma escolha que acompanha a marcação. `choice: null` segue o mapa. */
export interface FollowState<T> {
  marks: string;
  choice: T | null;
}

/** O estado depois de conferir as marcas atuais: o mesmo objeto se nada mudou. */
export function followMarks<T>(state: FollowState<T>, marked: readonly string[]): FollowState<T> {
  const marks = marked.join(',');
  if (marks === state.marks) return state;
  return { marks, choice: marks === '' ? state.choice : null };
}

/** Alvo único: a escolha válida ('' = sem alvo), senão o primeiro marcado, senão nenhum. */
export function resolveTarget(choice: string | null, marked: readonly string[], available: readonly string[]): string {
  return choice !== null && (choice === '' || available.includes(choice)) ? choice : (marked[0] ?? '');
}

/** As marcas de quem usa este app que podem ser alvo aqui, na ordem em que foram feitas. */
export function useMarkedTargets(available: readonly string[]): string[] {
  const table = useTable();
  const marked = table.status === 'table' ? (table.view.state.targets[table.view.info.playerId] ?? NO_TARGETS) : NO_TARGETS;
  return defaultSpellTargets(marked, available, 0).selected;
}

export function useFollowedChoice<T>(marked: readonly string[]): [T | null, (choice: T | null) => void] {
  const [state, setState] = useState<FollowState<T>>(() => ({ marks: marked.join(','), choice: null }));
  const current = followMarks(state, marked);
  if (current !== state) setState(current);
  return [current.choice, (choice) => { setState({ marks: current.marks, choice }); }];
}

/** Um alvo: `''` é "sem alvo". */
export function useTargetChoice(available: readonly string[]): [string, (id: string) => void] {
  const marked = useMarkedTargets(available);
  const [choice, setChoice] = useFollowedChoice<string>(marked);
  return [resolveTarget(choice, marked, available), setChoice];
}

/** Vários alvos, até `limit`. */
export function useTargetSelection(available: readonly string[], limit?: number): [string[], (ids: string[]) => void] {
  const marked = useMarkedTargets(available);
  const [choice, setChoice] = useFollowedChoice<string[]>(marked);
  return [choice?.filter((id) => available.includes(id)) ?? marked.slice(0, limit), setChoice];
}
