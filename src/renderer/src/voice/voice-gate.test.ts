import { describe, expect, it } from 'vitest';
import { meterOf, thresholdOf, VoiceGate } from './voice-gate';

const RATE = 48_000;
const BLOCK = 128;
function run(gate: VoiceGate, amplitude: number, seconds: number): number {
  let peak = 0;
  for (let n = 0; n < (RATE * seconds) / BLOCK; n++) {
    const output = new Float32Array(BLOCK);
    gate.process(new Float32Array(BLOCK).fill(amplitude), output);
    peak = Math.max(peak, ...output);
  }
  return peak;
}

describe('VoiceGate', () => {
  it('opens for speech, holds through a pause, and closes in silence', () => {
    const gate = new VoiceGate(RATE);
    gate.mode = 'voice';
    expect(run(gate, 0.0005, 0.2)).toBe(0);
    expect(run(gate, 0.2, 0.2)).toBeCloseTo(0.2);
    run(gate, 0, 0.2);
    expect(gate.open).toBe(true);
    run(gate, 0, 0.3);
    expect(gate.open).toBe(false);
  });

  it('keeps the start of the word that opened it', () => {
    const gate = new VoiceGate(RATE);
    gate.mode = 'voice';
    const out: number[] = [];
    for (let n = 0; n < 30; n++) {
      const output = new Float32Array(BLOCK);
      // Só o primeiro bloco tem som: ele sai inteiro, 30 ms depois.
      gate.process(new Float32Array(BLOCK).fill(n === 0 ? 0.5 : 0), output);
      out.push(...output);
    }
    expect(out.filter((v) => v > 0.49)).toHaveLength(BLOCK);
  });

  it('sends nothing while closed, and everything while the key is held', () => {
    const gate = new VoiceGate(RATE);
    expect(run(gate, 0.5, 0.2)).toBe(0);
    gate.mode = 'open';
    expect(run(gate, 0.001, 0.2)).toBeCloseTo(0.001);
    gate.mode = 'closed';
    run(gate, 0.5, 0.05);
    expect(run(gate, 0.5, 0.1)).toBe(0);
  });

  it('maps sensitivity and level to the same scale', () => {
    expect(thresholdOf(100)).toBeLessThan(thresholdOf(0));
    expect(meterOf(thresholdOf(0))).toBeCloseTo(1);
    expect(meterOf(thresholdOf(100))).toBeCloseTo(0);
    expect(meterOf(0)).toBe(0);
  });
});
