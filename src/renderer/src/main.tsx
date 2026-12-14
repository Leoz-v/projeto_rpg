import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from 'react-aria-components';
import { z } from 'zod';
import { App } from './App';
import './styles.css';
import './styles/lobby.css';
import './styles/table.css';
import './styles/battle.css';
import './styles/chat.css';
import './styles/visual-active-effects.css';
import './styles/content.css';

// Evita a sondagem `new Function("")` do JIT do Zod v4 sob a CSP restritiva do Electron.
z.config({ jitless: true });

const root = document.getElementById('root');
if (!root) throw new Error('Elemento #root não encontrado');

createRoot(root).render(
  <StrictMode>
    <I18nProvider locale={document.documentElement.lang}>
      <App />
    </I18nProvider>
  </StrictMode>,
);
