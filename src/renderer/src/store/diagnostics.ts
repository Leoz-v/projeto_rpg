import { MAX_ERROR_REPORT_CHARS } from '../../../shared/ipc';

/** Manda um erro da tela ao registro local do processo main (nota 0272). */
export function reportError(context: string, error: unknown, componentStack = ''): void {
  const detail = error instanceof Error ? error.stack ?? `${error.name}: ${error.message}` : String(error);
  // Os componentes vêm depois; metade do espaço basta à pilha do erro.
  const text = componentStack ? `${detail.slice(0, MAX_ERROR_REPORT_CHARS / 2)}\ncomponentes:${componentStack}` : detail;
  void window.vtt.reportError(`${context}: ${text}`.slice(0, MAX_ERROR_REPORT_CHARS));
}

/** Erros que ninguém tratou. O que vai ao `console.error` o main já escuta. */
export function watchErrors(): void {
  window.addEventListener('error', (event) => { reportError('Erro não tratado', event.error ?? event.message); });
  window.addEventListener('unhandledrejection', (event) => { reportError('Promessa rejeitada', event.reason); });
}
