import { Component, useEffect, type ReactNode } from 'react';
import { startExtensionLifetime, type ProjetoRpgExtensionLifetime, type ProjetoRpgOnExtensionVisible } from '../extensions/extension-lifetime';
import { useTabPanelActive } from './TidyPersistentTab';

export function extensionEnabled(id: string, predicate: ((context: unknown) => boolean) | undefined, context: unknown): boolean {
  try {
    return predicate ? predicate(context) : true;
  } catch (error) {
    console.error('Tidy extension predicate failed:', id, error);
    return false;
  }
}

export function invokeExtension(id: string, callback: (context: unknown) => void, context: unknown, onError?: (message: string) => void): void {
  const report = (error: unknown) => {
    console.error('Tidy extension action failed:', id, error);
    onError?.(error instanceof Error ? error.message : String(error));
  };
  try {
    Promise.resolve(callback(context)).catch(report);
  } catch (error) {
    report(error);
  }
}

interface BoundaryProps {
  id: string;
  children: ReactNode;
}

class ExtensionBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    console.error('Tidy extension rendering failed:', this.props.id, error);
  }

  override render(): ReactNode {
    return this.state.failed
      ? <p role="alert" className="color-text-lighter">Não foi possível carregar esta extensão.</p>
      : this.props.children;
  }
}

interface SafeExtensionProps {
  id: string;
  render?: (context: unknown) => unknown;
  context: unknown;
  onVisible?: ProjetoRpgOnExtensionVisible;
  lifetimeKey?: number;
  surface?: ProjetoRpgExtensionLifetime['surface'];
}

function ExtensionContent({ id, render, context, onVisible, surface = 'tab' }: SafeExtensionProps) {
  const active = useTabPanelActive();
  useEffect(() => {
    return active && onVisible ? startExtensionLifetime(id, surface, onVisible) : undefined;
  }, [active, id, surface, onVisible]);
  return <>{(render?.(context) as ReactNode) ?? null}</>;
}

export function SafeExtension(props: SafeExtensionProps) {
  return <ExtensionBoundary key={JSON.stringify([props.id, props.lifetimeKey])} id={props.id}>
    <ExtensionContent {...props} />
  </ExtensionBoundary>;
}
