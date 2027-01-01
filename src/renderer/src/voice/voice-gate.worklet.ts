import { type GateMode, VoiceGate } from './voice-gate';
import { PacketCutter } from './voice-playout';

/** O filtro na linha de áudio: não para quando a janela está minimizada. */
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

export interface GateSettings { mode: GateMode; threshold: number; /** Se o som também sai em pacotes, para ir pela mesa. */ relay: boolean }
export interface GateReport { level: number; open: boolean }

const REPORT_SECONDS = 0.06;

class VoiceGateProcessor extends AudioWorkletProcessor {
  private readonly gate = new VoiceGate(sampleRate);
  private readonly cutter = new PacketCutter();
  private relay = false;
  private elapsed = 0;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<GateSettings>) => {
      this.gate.mode = event.data.mode;
      this.gate.threshold = event.data.threshold;
      if (!event.data.relay) this.cutter.reset();
      this.relay = event.data.relay;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0]?.[0];
    if (!output) return true;
    this.gate.process(inputs[0]?.[0], output);
    const packet = this.relay ? this.cutter.push(output) : null;
    if (packet) this.port.postMessage(packet, [packet.buffer]);
    this.elapsed += output.length;
    if (this.elapsed >= sampleRate * REPORT_SECONDS) {
      this.elapsed = 0;
      this.port.postMessage({ level: this.gate.level, open: this.gate.open } satisfies GateReport);
    }
    return true;
  }
}

registerProcessor('voice-gate', VoiceGateProcessor);
