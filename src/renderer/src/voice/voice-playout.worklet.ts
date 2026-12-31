import { PlayoutBuffer } from './voice-playout';

/** Toca o som recebido pela mesa na linha de áudio, sem depender da tela. */
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

const REPORT_SECONDS = 0.06;

class VoicePlayoutProcessor extends AudioWorkletProcessor {
  private readonly buffer = new PlayoutBuffer();
  private elapsed = 0;
  private closed = false;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<Float32Array | null>) => {
      if (event.data) this.buffer.push(event.data);
      else this.closed = true;
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0]?.[0];
    if (output) {
      this.buffer.pull(output);
      this.elapsed += output.length;
      if (this.elapsed >= sampleRate * REPORT_SECONDS) {
        this.elapsed = 0;
        this.port.postMessage(this.buffer.level);
      }
    }
    return !this.closed;
  }
}

registerProcessor('voice-playout', VoicePlayoutProcessor);
