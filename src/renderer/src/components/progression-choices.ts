import type { PendingChoice } from 'rules-engine';
import type { Selection } from 'rules-engine/schemas';
import type { ProgressionSource } from '../../../shared/ipc';
import type { SessionCharacter } from '../../../shared/protocol';

type Row = ProgressionSource['advancements'][number];
interface RecordedChoice {
  selection: Selection;
  stepIndex: number;
  index: number;
}
interface BoundRow {
  row: Row;
  pending?: PendingChoice;
  recorded?: RecordedChoice;
}

/** Only bind uniquely identified, reached grants from the exact source.
 * The engine remains responsible for validity and candidate calculation.
 * Repeated IDs or nested choices are deliberately left to the general picker.
 */
export function bindProgressionChoices(source: ProgressionSource, pending: readonly PendingChoice[], steps: SessionCharacter['steps']): { rows: BoundRow[]; otherPending: PendingChoice[] } {
  const belongs = (ref: { kind: string; id: string }): boolean => ref.kind === source.kind && ref.id === source.id;
  const choices = pending.filter(choice => belongs(choice.source));
  const selections = steps.flatMap((step, stepIndex) => step.selections.flatMap((selection, index) =>
    belongs(selection.source) ? [{ selection, stepIndex, index }] : []));
  const linked = new Set<PendingChoice>();
  const rows = source.advancements.map((row): BoundRow => {
    if (row.level > source.level || row.choiceId === undefined) return { row };
    const id = row.choiceId;
    if (source.advancements.filter(entry => entry.choiceId === id).length !== 1) return { row };
    const matchingPending = choices.filter(choice => choice.choiceId === id);
    const matchingRecorded = selections.filter(entry => entry.selection.choiceId === id);
    if (matchingPending.length + matchingRecorded.length !== 1) return { row };
    const choice = matchingPending[0];
    if (choice) {
      linked.add(choice);
      return { row, pending: choice };
    }
    const recorded = matchingRecorded[0];
    return recorded ? { row, recorded } : { row };
  });
  return { rows, otherPending: choices.filter(choice => !linked.has(choice)) };
}
