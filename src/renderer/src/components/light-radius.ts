/** Valores em pés usados pelos sliders; penumbra é a extensão além da luz clara. */
export interface LightRadii {
  brightFeet: number;
  dimFeet: number;
  darknessFeet: number;
}

export type LightRadiusField = keyof LightRadii;

export function adjustLightRadii(current: LightRadii, field: LightRadiusField, value: number, linked: boolean): LightRadii {
  if (!Number.isFinite(value)) return current;
  const feet = Math.max(0, Math.min(300, Math.round(value)));
  if (linked && field !== 'darknessFeet') {
    return { ...current, brightFeet: feet, dimFeet: feet };
  }
  return { ...current, [field]: feet };
}

/**
 * Uma intenção em voo; enquanto ela aguarda o Host, somente o último ajuste fica na fila.
 * O último valor é enviado mesmo quando o componente fecha durante o arrasto.
 */
export function createLatestSaveQueue<T>() {
  let pending: { value: T; save: (value: T) => Promise<string | null>; done: (error: string | null) => void } | null = null;
  let sending = false;

  // A fila pode mudar durante o await; consultar por função evita estreitamento obsoleto.
  function hasPending(): boolean {
    return pending !== null;
  }

  async function drain(): Promise<void> {
    if (sending) return;
    sending = true;
    try {
      while (pending !== null) {
        const job = pending;
        pending = null;
        let error: string | null;
        try {
          error = await job.save(job.value);
        } catch {
          error = 'Não foi possível salvar os alcances da luz.';
        }
        if (!hasPending()) job.done(error);
      }
    } finally {
      sending = false;
    }
  }

  return {
    submit(value: T, save: (value: T) => Promise<string | null>, done: (error: string | null) => void): void {
      pending = { value, save, done };
      void drain();
    },
  };
}
