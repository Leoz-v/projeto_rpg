/** `voice`: abre quando a pessoa fala; `open`: tecla pressionada; `closed`: mudo ou tecla solta. */
export type GateMode = 'voice' | 'open' | 'closed';

/** Continua aberto entre as palavras e no fim das frases. */
const HOLD_SECONDS = 0.35;
/** O som sai com este atraso, para o começo da palavra que abriu o filtro não ser cortado. */
const LOOKAHEAD_SECONDS = 0.03;
/** Abre e fecha em rampa: um corte seco estala. */
const RAMP_SECONDS = 0.01;

/** Sensibilidade (0 a 100) para o volume mínimo, em RMS: mais sensível, mais fácil de abrir. */
export function thresholdOf(sensitivity: number): number {
  // De −20 dB (só voz alta) a −65 dB (quase tudo).
  return 10 ** ((-20 - (45 * Math.min(100, Math.max(0, sensitivity))) / 100) / 20);
}

/** Volume para a barra do medidor, de 0 a 1, na mesma escala da sensibilidade. */
export function meterOf(rms: number): number {
  if (rms <= 0) return 0;
  return Math.min(1, Math.max(0, (20 * Math.log10(rms) + 65) / 45));
}

/** O filtro do microfone (nota 0398), sem depender do navegador. Roda dentro do AudioWorklet. */
export class VoiceGate {
  mode: GateMode = 'closed';
  threshold = thresholdOf(50);
  /** Volume do último bloco. */
  level = 0;
  private readonly delay: Float32Array;
  private readonly step: number;
  private position = 0;
  private hold = 0;
  private gain = 0;

  constructor(private readonly sampleRate: number) {
    this.delay = new Float32Array(Math.max(1, Math.round(sampleRate * LOOKAHEAD_SECONDS)));
    this.step = 1 / (sampleRate * RAMP_SECONDS);
  }

  get open(): boolean {
    return this.mode === 'open' || (this.mode === 'voice' && this.hold > 0);
  }

  process(input: Float32Array | undefined, output: Float32Array): void {
    let sum = 0;
    for (let i = 0; i < output.length; i++) sum += (input?.[i] ?? 0) ** 2;
    this.level = Math.sqrt(sum / Math.max(1, output.length));
    if (this.mode === 'voice' && this.level >= this.threshold) this.hold = this.sampleRate * HOLD_SECONDS;
    else this.hold = this.mode === 'voice' ? Math.max(0, this.hold - output.length) : 0;
    const target = this.open ? 1 : 0;
    for (let i = 0; i < output.length; i++) {
      const delayed = this.delay[this.position] ?? 0;
      // Fechado, nada é guardado: ligar o microfone não solta o que foi dito antes.
      this.delay[this.position] = this.mode === 'closed' ? 0 : (input?.[i] ?? 0);
      this.position = (this.position + 1) % this.delay.length;
      this.gain = target > this.gain ? Math.min(target, this.gain + this.step) : Math.max(target, this.gain - this.step);
      output[i] = delayed * this.gain;
    }
  }
}
