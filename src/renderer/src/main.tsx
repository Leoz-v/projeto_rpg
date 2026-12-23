import { Opening } from './startup/opening';
import { hideOpening, openingTimes, openingView } from './startup/opening-view';
import { reportError, watchErrors } from './store/diagnostics';

/**
 * A entrada só cuida da abertura (nota 0318): importe o resto em `app-root.tsx`,
 * para a barra aparecer antes de o código e o CSS da tela carregarem.
 */

watchErrors();

let mountApp: () => Promise<boolean>;
let tableOpen = false;
const app = new Opening([
  { id: 'base', expectedMs: 80, load: () => import('./store/table') },
  { id: 'app', expectedMs: 170, load: async () => { ({ mountApp } = await import('./app-root')); } },
  { id: 'state', expectedMs: 80, load: async () => { tableOpen = await mountApp(); } },
], openingTimes);

void app.attach(openingView);
app.run().then(() => {
  app.detach();
  // Com uma mesa aberta, a tela dela assume o aviso (`useTableScreen`).
  if (!tableOpen) hideOpening();
}, (error: unknown) => { reportError('Falha ao abrir a tela', error); });
