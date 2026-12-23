import './styles';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from 'react-aria-components';
import { z } from 'zod';
import { App } from './App';
import { CrashBoundary } from './components/CrashBoundary';
import { subscribeTable, tableSnapshot } from './store/table';

// Evita a sondagem `new Function("")` do JIT do Zod v4 sob a CSP restritiva do Electron.
z.config({ jitless: true });

/** Desenha o app e responde se há uma mesa aberta (a janela pode ter recarregado). */
export function mountApp(): Promise<boolean> {
  const root = document.getElementById('root');
  if (!root) throw new Error('Elemento #root não encontrado');
  createRoot(root).render(
    <StrictMode>
      <I18nProvider locale={document.documentElement.lang}>
        <CrashBoundary><App /></CrashBoundary>
      </I18nProvider>
    </StrictMode>,
  );
  return new Promise((resolve) => {
    const check = () => {
      const { status } = tableSnapshot();
      if (status === 'loading') return;
      stop();
      resolve(status === 'table');
    };
    const stop = subscribeTable(check);
    check();
  });
}
