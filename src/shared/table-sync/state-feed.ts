import type { SyncedTableView, TableEvent, TableFeedEvent, TableView } from '../ipc';
import { diffState } from './state-diff';

/** Acima disto, o estado inteiro sai mais barato que aplicar as operações. */
const MAX_OPS = 2_000;

/**
 * O que a tela recebe da mesa (nota 0267): só o que mudou desde o último
 * estado enviado. Cada estado tem um número (`sync`), que só cresce, inclusive
 * entre mesas; a mudança diz de qual número parte, e a tela que não o tiver
 * pede a mesa inteira (`getTable`).
 */
export class StateFeed {
  private sync = 0;
  private last: Pick<TableView, 'state' | 'chatFrom'> | undefined;

  /** O evento como vai para a tela. */
  encode(event: TableEvent): TableFeedEvent {
    if (event.kind === 'closed') this.last = undefined;
    if (event.kind !== 'state') return event;
    const { state, ...rest } = event;
    const { last, sync: base } = this;
    this.last = { state, chatFrom: event.chatFrom };
    this.sync++;
    if (last?.state.campaign.id === state.campaign.id) {
      const ops = diffState(last.state, state);
      if (ops.length <= MAX_OPS) return { ...rest, kind: 'patch', base, sync: this.sync, ops };
    }
    return { ...event, sync: this.sync };
  }

  /** A mesa inteira. Consultar não muda o número se a tela já podia ter este estado. */
  view(view: TableView): SyncedTableView {
    const { last } = this;
    if (!last || last.chatFrom !== view.chatFrom || last.state.campaign.id !== view.state.campaign.id || diffState(last.state, view.state).length > 0) {
      this.last = { state: view.state, chatFrom: view.chatFrom };
      this.sync++;
    }
    return { ...view, sync: this.sync };
  }
}
