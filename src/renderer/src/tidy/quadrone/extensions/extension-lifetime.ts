export interface ProjetoRpgExtensionLifetime {
  readonly extensionId: string;
  readonly surface: 'tab' | 'content';
  /** Aborted when the surface hides, unmounts, or the registration is replaced. */
  readonly signal: AbortSignal;
}

type Dispose = () => void | Promise<void>;
export type ProjetoRpgOnExtensionVisible = (context: ProjetoRpgExtensionLifetime) => void | Dispose | Promise<void | Dispose>;

export function startExtensionLifetime(
  extensionId: string,
  surface: ProjetoRpgExtensionLifetime['surface'],
  onVisible: ProjetoRpgOnExtensionVisible,
): () => void {
  const controller = new AbortController();
  const context = Object.freeze({ extensionId, surface, signal: controller.signal });
  let cleanup: Dispose | undefined;
  const report = (error: unknown) => console.error('Tidy extension lifecycle failed:', extensionId, error);
  const runCleanup = (dispose: Dispose) => {
    try { void Promise.resolve(dispose()).catch(report); } catch (error) { report(error); }
  };
  const accept = (dispose: void | Dispose) => {
    if (typeof dispose !== 'function') return;
    if (controller.signal.aborted) runCleanup(dispose);
    else cleanup = dispose;
  };
  try {
    const result = onVisible(context);
    if (typeof result === 'function') accept(result);
    else if (result) void Promise.resolve(result).then(accept, report);
  } catch (error) { report(error); }

  return () => {
    if (controller.signal.aborted) return;
    const dispose = cleanup;
    cleanup = undefined;
    controller.abort();
    if (dispose) runCleanup(dispose);
  };
}
