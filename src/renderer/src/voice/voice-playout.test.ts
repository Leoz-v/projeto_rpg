import { describe, expect, it } from 'vitest';
import { PACKET_SAMPLES, PacketCutter, PlayoutBuffer } from './voice-playout';

const BLOCK = 128;
const packet = (value = 0.5) => new Float32Array(PACKET_SAMPLES).fill(value);

/** Toca `packets` pacotes de tempo e devolve quantas amostras tiveram som. */
function play(buffer: PlayoutBuffer, packets: number): number {
  let heard = 0;
  const out = new Float32Array(BLOCK);
  for (let i = 0; i < (packets * PACKET_SAMPLES) / BLOCK; i++) {
    buffer.pull(out);
    heard += out.filter((v) => v !== 0).length;
  }
  return heard;
}

describe('PacketCutter', () => {
  it('cuts sound into whole packets and skips silence', () => {
    const cutter = new PacketCutter();
    const cut = (value: number) => {
      const packets = [];
      for (let i = 0; i < PACKET_SAMPLES / BLOCK; i++) packets.push(cutter.push(new Float32Array(BLOCK).fill(value)));
      return packets.filter((p) => p !== null);
    };
    expect(cut(0.5)).toEqual([packet()]);
    expect(cut(0)).toEqual([]);
    expect(cut(0.25)).toEqual([packet(0.25)]);
  });
});

describe('PlayoutBuffer', () => {
  it('waits for two packets, then plays everything in order', () => {
    const buffer = new PlayoutBuffer();
    buffer.push(packet(0.1));
    expect(play(buffer, 1)).toBe(0);
    buffer.push(packet(0.2));
    const out = new Float32Array(2 * PACKET_SAMPLES);
    buffer.pull(out);
    expect(out[0]).toBeCloseTo(0.1);
    expect(out.at(-1)).toBeCloseTo(0.2);
    expect(buffer.level).toBeGreaterThan(0.1);
  });

  it('plays speech shorter than the wait', () => {
    const buffer = new PlayoutBuffer();
    buffer.push(packet());
    expect(play(buffer, 4)).toBe(PACKET_SAMPLES);
    expect(buffer.level).toBe(0);
  });

  it('waits longer after the network cuts a sentence, and less again after pauses', () => {
    const buffer = new PlayoutBuffer();
    const speak = () => { buffer.push(packet()); buffer.push(packet()); };
    speak();
    expect(play(buffer, 3)).toBe(2 * PACKET_SAMPLES);
    speak();
    // Agora dois pacotes não bastam para começar na hora.
    expect(play(buffer, 0.5)).toBe(0);
    expect(play(buffer, 20)).toBe(2 * PACKET_SAMPLES);
    speak();
    expect(play(buffer, 0.5)).toBeGreaterThan(0);
  });

  it('drops the backlog a stalled network delivers at once', () => {
    const buffer = new PlayoutBuffer();
    for (let i = 0; i < 50; i++) buffer.push(packet());
    expect(play(buffer, 60)).toBeLessThanOrEqual(6 * PACKET_SAMPLES);
  });
});
