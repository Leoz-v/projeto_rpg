/**
 * Uma abertura em etapas, com barra de progresso (nota 0318). Não conhece a tela:
 * `opening-view.ts` desenha. Cada etapa é um trabalho de verdade; dentro dela, a
 * barra anda no ritmo que a etapa levou da última vez neste computador.
 */

export interface OpeningStage {
  id: string;
  /** Quanto costuma levar, antes de haver uma medida deste computador. */
  expectedMs: number;
  load: () => Promise<unknown>;
}

export interface OpeningView {
  /** A barra vai a `from` e desliza até `to` em `ms`. Resolve quando isso já está na tela. */
  progress(from: number, to: number, ms: number): Promise<void>;
  fail(): void;
}

export interface TimeStore {
  read(): Record<string, number>;
  write(times: Record<string, number>): void;
}

/** A barra não completa a etapa sozinha: o resto só anda quando ela termina. */
const REACH = 0.9;
const MIN_MS = 20;

export function stageSpans(stages: readonly OpeningStage[], times: Record<string, number>): { from: number; to: number; ms: number }[] {
  const expected = stages.map(({ id, expectedMs }) => Math.max(MIN_MS, times[id] ?? expectedMs));
  const total = expected.reduce((sum, ms) => sum + ms, 0);
  let done = 0;
  return expected.map((ms) => {
    const from = done / total;
    done += ms;
    return { from, to: from + (ms / total) * REACH, ms };
  });
}

export class Opening {
  private index = 0;
  private running: Promise<void> | undefined;
  private view: OpeningView | undefined;
  private startedAt = 0;

  constructor(private readonly stages: readonly OpeningStage[], private readonly store: TimeStore, private readonly now: () => number = () => performance.now()) {}

  /** Mostra a barra a partir de onde a abertura estiver, inclusive no meio de uma etapa. */
  async attach(view: OpeningView): Promise<void> {
    this.view = view;
    await this.paint(this.running ? this.now() - this.startedAt : 0);
  }

  detach(): void {
    this.view = undefined;
  }

  /** Uma vez só, mesmo pedida várias vezes. Depois de uma falha, tenta de novo a etapa que faltou. */
  run(): Promise<void> {
    this.running ??= this.advance().catch((error: unknown) => {
      this.running = undefined;
      this.view?.fail();
      throw error;
    });
    return this.running;
  }

  private async advance(): Promise<void> {
    for (; this.index < this.stages.length; this.index++) {
      const stage = this.stages[this.index];
      if (!stage) return;
      this.startedAt = this.now();
      await this.paint(0);
      const started = this.now();
      await stage.load();
      this.store.write({ ...this.store.read(), [stage.id]: Math.round(this.now() - started) });
    }
  }

  private async paint(elapsed: number): Promise<void> {
    const span = stageSpans(this.stages, this.store.read())[this.index];
    if (!this.view || !span) return;
    const part = Math.min(1, elapsed / span.ms);
    await this.view.progress(span.from + (span.to - span.from) * part, span.to, span.ms * (1 - part));
  }
}
