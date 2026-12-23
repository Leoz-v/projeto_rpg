import type { OpeningView, TimeStore } from './opening';

/**
 * O aviso de abertura, que já vem pronto no `index.html` e fica fora do React:
 * ele precisa existir antes do código da tela (nota 0318).
 */

const find = (selector: string): HTMLElement | null => document.querySelector(selector);

/** Espera a tela desenhar. Uma janela minimizada não desenha: o relógio garante a abertura. */
const painted = (): Promise<void> => new Promise((resolve) => {
  window.setTimeout(resolve, 60);
  requestAnimationFrame(() => { requestAnimationFrame(() => { resolve(); }); });
});

export const openingView: OpeningView = {
  progress: async (from, to, ms) => {
    const bar = find('#opening [role="progressbar"]');
    const fill = find('#opening .opening-fill');
    if (!bar || !fill) return;
    bar.setAttribute('aria-valuenow', String(Math.round(from * 100)));
    // Só `transform`: o navegador anima fora da thread que carrega o código, e a barra não congela.
    fill.style.transition = 'none';
    fill.style.transform = `scaleX(${from})`;
    fill.getBoundingClientRect();
    fill.style.transition = `transform ${Math.round(ms)}ms linear`;
    fill.style.transform = `scaleX(${to})`;
    await painted();
  },
  fail: () => {
    find('#opening')?.classList.add('opening-failed');
    const label = find('#opening .opening-label');
    if (label) label.textContent = 'Não foi possível abrir. Feche o app e abra de novo; se continuar, reinstale-o.';
  },
};

export function showOpening(text: string): void {
  const root = find('#opening');
  const label = find('#opening .opening-label');
  if (label) label.textContent = text;
  root?.classList.remove('opening-failed');
  if (root) root.hidden = false;
}

export function hideOpening(): void {
  const root = find('#opening');
  if (root) root.hidden = true;
}

const KEY = 'vtt:opening-times';

/** Quanto cada etapa levou da última vez. Sem armazenamento, valem as estimativas. */
export const openingTimes: TimeStore = {
  read: () => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      if (typeof value !== 'object' || value === null) return {};
      return Object.fromEntries(Object.entries(value).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1])));
    } catch {
      return {};
    }
  },
  write: (times) => {
    try { localStorage.setItem(KEY, JSON.stringify(times)); } catch { /* Perfil sem armazenamento local. */ }
  },
};
