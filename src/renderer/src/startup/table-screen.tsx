import { type ReactNode, useEffect, useSyncExternalStore } from 'react';
import type { TableView } from '../../../shared/ipc';
import { reportError } from '../store/diagnostics';
import { Opening } from './opening';
import { hideOpening, openingTimes, openingView, showOpening } from './opening-view';

/**
 * A mesa é quase todo o código do app: mapas, dados e fichas. Ela carrega depois
 * da tela inicial, em partes, para uma não atrasar a outra (nota 0318).
 */

type RenderTable = (view: TableView) => ReactNode;

let render: RenderTable | null = null;
const listeners = new Set<() => void>();

const table = new Opening([
  { id: 'maps', expectedMs: 250, load: () => import('../components/MapView') },
  { id: 'dice', expectedMs: 120, load: () => import('../components/IntegratedDice') },
  { id: 'sheets', expectedMs: 200, load: () => import('../components/TidySheetHost') },
  { id: 'table', expectedMs: 150, load: async () => {
    const { TableScreen } = await import('../components/TableScreen');
    render = (view) => <TableScreen view={view} />;
    for (const listener of listeners) listener();
  } },
], openingTimes);

const load = () => { table.run().catch((error: unknown) => { reportError('Falha ao carregar a mesa', error); }); };
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** Desenha a mesa, ou `null` enquanto carrega. Com a mesa aberta, a espera aparece com a barra. */
export function useTableScreen(open: boolean): RenderTable | null {
  const ready = useSyncExternalStore(subscribe, () => render);
  const waiting = open && ready === null;
  useEffect(() => {
    if (!waiting) return;
    showOpening('Abrindo a mesa…');
    void table.attach(openingView);
    load();
    return () => {
      table.detach();
      hideOpening();
    };
  }, [waiting]);
  // Na tela inicial, a mesa vai carregando enquanto a pessoa preenche o formulário.
  useEffect(() => {
    const timer = window.setTimeout(load, 400);
    return () => { window.clearTimeout(timer); };
  }, []);
  return ready;
}
