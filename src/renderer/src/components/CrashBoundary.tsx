import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportError } from '../store/diagnostics';
import { CopyDiagnostics } from './CopyDiagnostics';

/**
 * Um erro ao desenhar a tela deixaria a janela vazia. A mesa vive no processo
 * main: recarregar a tela a traz de volta sem derrubar ninguém.
 */
export class CrashBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    reportError('Falha ao desenhar a tela', error, info.componentStack ?? '');
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="startup">
        <div className="crash" role="alert">
          <h1>A tela parou de funcionar</h1>
          <p>A mesa continua aberta. Recarregue a tela para voltar; textos que você não enviou serão perdidos.</p>
          <button type="button" onClick={() => { window.location.reload(); }}>Recarregar a tela</button>
          <CopyDiagnostics />
        </div>
      </main>
    );
  }
}
