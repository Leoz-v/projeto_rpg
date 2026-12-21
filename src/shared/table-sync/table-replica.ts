import type { SyncedTableView, TableEvent, TableFeedEvent, TableView } from '../ipc';
import { applyPatch, PatchError } from '../protocol';

type StateEvent = Extract<TableEvent, { kind: 'state' }>;

/**
 * A cópia da mesa que a tela mantém com as mudanças que recebe (nota 0267). O
 * que não mudou continua sendo o mesmo objeto. Uma mudança que não parte do
 * estado da tela (perdida no meio de uma entrada, por exemplo) é descartada, e
 * a mesa inteira é pedida de novo.
 */
export class TableReplica {
  private state: TableView['state'] | undefined;
  private sync = 0;
  /** O estado mais novo anunciado, mesmo que não tenha dado para aplicar. */
  private announced = 0;

  /** Falta algum estado já anunciado. */
  get behind(): boolean {
    return this.state !== undefined && this.sync < this.announced;
  }

  /** Recebe a mesa inteira. `false` se a tela já tem um estado mais novo ou este mesmo. */
  install({ sync, state }: SyncedTableView): boolean {
    if (this.state !== undefined && sync <= this.sync) return false;
    this.state = state;
    this.sync = sync;
    return true;
  }

  /** Fora da mesa. Os números continuam crescendo na próxima. */
  clear(): void {
    this.state = undefined;
  }

  /** O estado completo depois do evento, ou `undefined` se ele não se aplica (ver `behind`). */
  accept(event: Extract<TableFeedEvent, { kind: 'state' | 'patch' }>): StateEvent | undefined {
    this.announced = Math.max(this.announced, event.sync);
    if (this.state === undefined || event.sync <= this.sync) return undefined;
    if (event.kind === 'state') {
      this.state = event.state;
    } else {
      if (event.base !== this.sync) return undefined;
      try {
        this.state = applyPatch(this.state, event.ops);
      } catch (err: unknown) {
        if (!(err instanceof PatchError)) throw err;
        return undefined;
      }
    }
    this.sync = event.sync;
    const { rev, chatFrom, chatEpoch, persistence } = event;
    return { kind: 'state', rev, state: this.state, chatFrom, ...(chatEpoch === undefined ? {} : { chatEpoch }), ...(persistence ? { persistence } : {}) };
  }
}
