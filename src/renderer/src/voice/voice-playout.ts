/** Todo o som que passa pela mesa usa esta taxa, a do Opus. */
export const RELAY_RATE = 48_000;
/** Cada pacote leva 40 ms: menos mensagens na rede, com pouco atraso a mais. */
export const PACKET_SAMPLES = (RELAY_RATE * 40) / 1000;

/** Junta os blocos do microfone em pacotes. O silêncio do filtro fechado não vira pacote. */
export class PacketCutter {
  private packet = new Float32Array(PACKET_SAMPLES);
  private filled = 0;
  private sound = false;

  push(block: Float32Array): Float32Array<ArrayBuffer> | null {
    let full: Float32Array<ArrayBuffer> | null = null;
    for (const sample of block) {
      this.packet[this.filled++] = sample;
      if (sample !== 0) this.sound = true;
      if (this.filled < PACKET_SAMPLES) continue;
      if (this.sound) {
        full = this.packet;
        this.packet = new Float32Array(PACKET_SAMPLES);
      }
      this.reset();
    }
    return full;
  }

  reset(): void {
    this.filled = 0;
    this.sound = false;
  }
}

/** Espera antes de tocar: cobre a diferença de chegada entre os pacotes. */
const MIN_WAIT = 2 * PACKET_SAMPLES;
const MAX_WAIT = 6 * PACKET_SAMPLES;
/** O que passa disto acima da espera é atraso acumulado, e é descartado. */
const MAX_EXTRA = 4 * PACKET_SAMPLES;
/** Som que volta antes disto era a mesma frase, cortada pela rede; depois, uma pausa de quem fala. */
const SAME_SPEECH = RELAY_RATE * 0.3;

/**
 * A fila do som recebido pela mesa (nota 0400). Uma rede irregular aumenta a
 * espera, e cada pausa normal na fala a diminui de novo.
 */
export class PlayoutBuffer {
  /** Volume do último bloco tocado. */
  level = 0;
  private readonly queue: Float32Array[] = [];
  private offset = 0;
  private buffered = 0;
  private wait = MIN_WAIT;
  private playing = false;
  /** Amostras desde que a fila secou, ou desde o primeiro pacote ainda não tocado. */
  private idle = SAME_SPEECH;

  push(packet: Float32Array): void {
    if (!this.playing && this.buffered === 0) {
      const step = this.idle < SAME_SPEECH ? PACKET_SAMPLES : -PACKET_SAMPLES;
      this.wait = Math.min(MAX_WAIT, Math.max(MIN_WAIT, this.wait + step));
      this.idle = 0;
    }
    this.queue.push(packet);
    this.buffered += packet.length;
    if (this.buffered > this.wait + MAX_EXTRA) while (this.buffered > this.wait) this.drop();
  }

  pull(output: Float32Array): void {
    output.fill(0);
    this.level = 0;
    if (!this.playing) {
      this.idle += output.length;
      // Uma fala mais curta que a espera também toca.
      if (this.buffered === 0 || (this.buffered < this.wait && this.idle < this.wait)) return;
      this.playing = true;
    }
    let sum = 0;
    for (let i = 0; i < output.length; i++) {
      const packet = this.queue[0];
      if (!packet) {
        this.playing = false;
        this.idle = 0;
        break;
      }
      const sample = packet[this.offset++] ?? 0;
      output[i] = sample;
      sum += sample ** 2;
      this.buffered--;
      if (this.offset >= packet.length) {
        this.queue.shift();
        this.offset = 0;
      }
    }
    this.level = Math.sqrt(sum / Math.max(1, output.length));
  }

  private drop(): void {
    const packet = this.queue.shift();
    this.buffered -= (packet?.length ?? this.buffered) - this.offset;
    this.offset = 0;
  }
}
