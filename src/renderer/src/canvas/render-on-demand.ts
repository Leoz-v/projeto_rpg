/** Garantia: um aviso esquecido atrasa a tela, mas nunca a deixa parada. */
export const SAFETY_REDRAW_MS = 1_000;

/**
 * Decide se o quadro precisa ser desenhado. O PixiJS redesenha sempre, mesmo sem
 * mudança; sem aceleração de vídeo, isso ocupa o processador o tempo todo.
 */
export class RenderOnDemand {
  private pending = true;
  private drawnAt = -Infinity;

  /** A cena mudou: desenha no próximo quadro. */
  readonly request = (): void => {
    this.pending = true;
  };

  /** `animating`: algo se move sozinho neste quadro. */
  take(now: number, animating: boolean): boolean {
    if (!this.pending && !animating && now - this.drawnAt < SAFETY_REDRAW_MS) return false;
    this.pending = false;
    this.drawnAt = now;
    return true;
  }
}
