import { PACKET_SAMPLES, RELAY_RATE } from './voice-playout';
import playoutUrl from './voice-playout.worklet?worker&url';

/** O som que passa pela mesa quando não há caminho direto (nota 0400), em Opus. */

const BITRATE = 24_000;
const PACKET_MICROSECONDS = (PACKET_SAMPLES / RELAY_RATE) * 1_000_000;

export class RelayEncoder {
  private encoder: AudioEncoder | undefined;
  private packets = 0;

  constructor(private readonly send: (data: string) => void) {}

  push(samples: Float32Array<ArrayBuffer>): void {
    this.encoder ??= this.open();
    const audio = new AudioData({
      format: 'f32-planar', sampleRate: RELAY_RATE, numberOfFrames: samples.length, numberOfChannels: 1,
      timestamp: this.packets++ * PACKET_MICROSECONDS, data: samples,
    });
    this.encoder.encode(audio);
    audio.close();
  }

  close(): void {
    if (this.encoder && this.encoder.state !== 'closed') this.encoder.close();
    this.encoder = undefined;
  }

  private open(): AudioEncoder {
    const encoder = new AudioEncoder({
      output: (chunk) => {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        this.send(btoa(String.fromCharCode(...bytes)));
      },
      error: (err) => {
        console.warn('Voz: falha ao comprimir o som', err);
        if (this.encoder === encoder) this.encoder = undefined;
      },
    });
    encoder.configure({
      codec: 'opus', sampleRate: RELAY_RATE, numberOfChannels: 1, bitrate: BITRATE,
      opus: { frameDuration: PACKET_MICROSECONDS },
    });
    return encoder;
  }
}

/** A saída de som comum a todos os que chegam pela mesa. */
export class RelayOutput {
  /** `setSinkId` existe no Chromium, mas ainda não nos tipos do TypeScript. */
  private readonly context = new AudioContext({ sampleRate: RELAY_RATE }) as AudioContext & { setSinkId: (deviceId: string) => Promise<void> };
  private readonly ready = this.context.audioWorklet.addModule(playoutUrl).then(() => this.context.resume());

  constructor(deviceId: string) {
    this.setDevice(deviceId);
  }

  setDevice(deviceId: string): void {
    // Aparelho desligado: continua no atual.
    void this.context.setSinkId(deviceId).catch(() => undefined);
  }

  async player(onLevel: (level: number) => void): Promise<{ node: AudioWorkletNode; volume: GainNode }> {
    await this.ready;
    const node = new AudioWorkletNode(this.context, 'voice-playout', { numberOfInputs: 0, outputChannelCount: [1] });
    node.port.onmessage = (event: MessageEvent<number>) => { onLevel(event.data); };
    const volume = this.context.createGain();
    node.connect(volume).connect(this.context.destination);
    return { node, volume };
  }

  close(): void {
    void this.context.close().catch(() => undefined);
  }
}

/** O som de uma pessoa recebido pela mesa. Só abre alguma coisa quando chega o primeiro pacote. */
export class RelayPlayer {
  private decoder: AudioDecoder | undefined;
  private player: Awaited<ReturnType<RelayOutput['player']>> | undefined;
  private opening = false;
  private closed = false;
  private packets = 0;
  private heard = 0;
  private gain = 1;

  constructor(private readonly output: () => RelayOutput) {}

  /** Volume do que está tocando, de 0 a 1. */
  get level(): number {
    return this.gain === 0 ? 0 : this.heard;
  }

  setPlayback(muted: boolean, volume: number): void {
    this.gain = muted ? 0 : Math.min(1, Math.max(0, volume / 100));
    if (this.player) this.player.volume.gain.value = this.gain;
  }

  receive(data: string): void {
    if (this.closed) return;
    if (!this.player) {
      // Os primeiros milissegundos se perdem enquanto a saída abre.
      void this.open();
      return;
    }
    this.decoder ??= this.decode();
    this.decoder.decode(new EncodedAudioChunk({
      type: 'key', timestamp: this.packets++ * PACKET_MICROSECONDS, data: Uint8Array.from(atob(data), (char) => char.charCodeAt(0)),
    }));
  }

  close(): void {
    this.closed = true;
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.player?.node.port.postMessage(null);
    this.player?.node.disconnect();
    this.player?.volume.disconnect();
  }

  private async open(): Promise<void> {
    if (this.opening) return;
    this.opening = true;
    try {
      const player = await this.output().player((level) => { this.heard = level; });
      if (this.closed) {
        player.node.port.postMessage(null);
        player.node.disconnect();
        return;
      }
      this.player = player;
      player.volume.gain.value = this.gain;
    } catch (err: unknown) {
      if (!this.closed) console.warn('Voz: falha ao abrir a saída de som', err);
    } finally {
      this.opening = false;
    }
  }

  private decode(): AudioDecoder {
    const decoder = new AudioDecoder({
      output: (audio) => {
        const samples = new Float32Array(audio.numberOfFrames);
        audio.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
        audio.close();
        this.player?.node.port.postMessage(samples, [samples.buffer]);
      },
      error: (err) => {
        // Um pacote estragado não encerra a conversa: o próximo abre outro.
        console.warn('Voz: falha ao abrir o som recebido', err);
        if (this.decoder === decoder) this.decoder = undefined;
      },
    });
    decoder.configure({ codec: 'opus', sampleRate: RELAY_RATE, numberOfChannels: 1 });
    return decoder;
  }
}
