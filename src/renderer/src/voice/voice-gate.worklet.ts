import { type GateMode, VoiceGate } from './voice-gate';

/** O filtro na linha de áudio: não para quando a janela está minimizada. */
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

export interface GateSettings { mode: GateMode; threshold: number }
export interface GateReport { level: number; open: boolean }

const REPORT_SECONDS = 0.06;

class VoiceGateProcessor extends AudioWorkletProcessor {
  private readonly gate = new VoiceGate(sampleRate);
  private elapsed = 0;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<GateSettings>) => {
      this.gate.mode = event.data.mode;
      this.gate.threshold = event.data.threshold;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0]?.[0];
    if (!output) return true;
    this.gate.process(inputs[0]?.[0], output);
    this.elapsed += output.length;
    if (this.elapsed >= sampleRate * REPORT_SECONDS) {
      this.elapsed = 0;
      this.port.postMessage({ level: this.gate.level, open: this.gate.open } satisfies GateReport);
    }
    return true;
  }
}

registerProcessor('voice-gate', VoiceGateProcessor);
