import { clamp01 } from './fx-brush';
import type { FxElement } from './fx-elements';

/**
 * `swing`: a blade or club through the air. `launch`: something leaves the
 * caster or the bow. `hit`: it lands. `area`: an area breaks out.
 */
export type FxMoment = 'swing' | 'launch' | 'hit' | 'area' | 'heal' | 'shield' | 'teleport';
export interface FxCue {
  moment: FxMoment;
  element: FxElement;
  /** The weapon behind a blow or a shot, when it is not magic. */
  weapon?: 'blade' | 'point' | 'club' | 'arrow';
  strong?: boolean;
}

export const cueKey = ({ moment, element, weapon, strong }: FxCue): string => [moment, element, weapon ?? '', strong ? 'strong' : ''].join(':');

interface Layer {
  /** Seconds. The sound falls to silence at the end of `length`. */
  at?: number;
  length: number;
  attack?: number;
  gain: number;
  /** Hertz: the pitch of a tone, or the center of filtered noise. It slides from one to the other. */
  from: number;
  to?: number;
}
interface Tone extends Layer { wave: 'sine' | 'triangle' | 'saw'; wobble?: number }
interface Breath extends Layer { band: 'low' | 'band' | 'high'; crackle?: number }
type Part = Tone | Breath;

const tone = (from: number, to: number, length: number, gain: number, more: Partial<Tone> = {}): Tone => ({ wave: 'sine', from, to, length, gain, ...more });
const air = (band: Breath['band'], from: number, to: number, length: number, gain: number, more: Partial<Breath> = {}): Breath => ({ band, from, to, length, gain, ...more });

const LAUNCH: Record<FxElement, readonly Part[]> = {
  steel: [air('band', 1600, 700, 0.16, 0.5, { attack: 0.02 })],
  fire: [air('low', 350, 1500, 0.42, 0.9, { attack: 0.07 }), tone(120, 70, 0.3, 0.25)],
  frost: [tone(1500, 2500, 0.36, 0.14, { attack: 0.03 }), tone(2250, 3300, 0.3, 0.08, { attack: 0.05 }), air('high', 5200, 6500, 0.3, 0.12, { attack: 0.05 })],
  storm: [air('band', 2600, 3800, 0.28, 0.8, { crackle: 60 }), tone(900, 240, 0.18, 0.12, { wave: 'saw' })],
  sonic: [tone(190, 80, 0.36, 0.5, { attack: 0.03 }), air('low', 500, 200, 0.3, 0.4, { attack: 0.03 })],
  ooze: [tone(240, 420, 0.3, 0.35, { wobble: 19 }), air('low', 700, 380, 0.24, 0.4, { attack: 0.03 })],
  holy: [tone(660, 660, 0.5, 0.17, { attack: 0.07 }), tone(990, 990, 0.45, 0.12, { attack: 0.09 }), tone(1320, 1320, 0.4, 0.07, { attack: 0.1 })],
  shadow: [tone(196, 110, 0.5, 0.36, { wave: 'triangle', attack: 0.06, wobble: 7 }), air('low', 800, 260, 0.45, 0.4, { attack: 0.08 })],
  arcane: [tone(420, 1050, 0.3, 0.24, { attack: 0.02 }), tone(630, 1580, 0.28, 0.1, { attack: 0.03 }), air('band', 1800, 3000, 0.24, 0.16, { attack: 0.04 })],
};

const HIT: Record<FxElement, readonly Part[]> = {
  steel: [tone(190, 90, 0.14, 0.4), air('band', 2600, 1300, 0.1, 0.55)],
  fire: [air('low', 1700, 240, 0.55, 1.1), tone(125, 45, 0.32, 0.6), air('band', 3200, 2200, 0.5, 0.35, { at: 0.05, crackle: 34 })],
  frost: [air('high', 4200, 5600, 0.16, 0.5), tone(2380, 2300, 0.4, 0.16), tone(3170, 3080, 0.32, 0.12, { at: 0.03 }), tone(4120, 4020, 0.24, 0.08, { at: 0.07 }), tone(170, 80, 0.14, 0.3)],
  storm: [air('band', 3400, 1500, 0.34, 1.1, { crackle: 80 }), tone(140, 45, 0.3, 0.5), tone(1500, 180, 0.12, 0.16, { wave: 'saw' })],
  sonic: [tone(210, 70, 0.45, 0.6), air('low', 1500, 260, 0.5, 0.9), tone(170, 70, 0.35, 0.35, { at: 0.12 })],
  ooze: [air('low', 1200, 320, 0.3, 0.8), tone(300, 110, 0.24, 0.45, { wobble: 24 }), air('high', 4600, 3400, 0.45, 0.13, { at: 0.06, attack: 0.04 })],
  holy: [tone(784, 784, 0.75, 0.24), tone(1176, 1176, 0.65, 0.16), tone(1568, 1568, 0.55, 0.1, { at: 0.03 }), tone(196, 98, 0.24, 0.32), air('high', 5000, 7000, 0.4, 0.1, { attack: 0.03 })],
  shadow: [tone(170, 82, 0.6, 0.5, { wave: 'triangle', wobble: 9 }), air('low', 900, 220, 0.6, 0.7, { attack: 0.02 }), tone(311, 207, 0.45, 0.25, { attack: 0.05 })],
  arcane: [tone(980, 330, 0.28, 0.32), tone(1470, 495, 0.24, 0.16), tone(130, 60, 0.2, 0.42), air('band', 2800, 1400, 0.2, 0.3)],
};

/** An area is the same matter, lower, longer and with a body underneath. */
const BODY: Record<FxElement, readonly Part[]> = {
  steel: [tone(110, 45, 0.6, 0.5), air('low', 1400, 240, 1, 1), air('band', 800, 400, 0.8, 0.4, { at: 0.05 })],
  fire: [tone(105, 42, 0.8, 0.55), air('low', 2200, 260, 1.5, 1.2, { attack: 0.012 }), air('band', 900, 420, 1.2, 0.5, { at: 0.06, attack: 0.05 }), air('band', 2600, 1500, 1.3, 0.35, { at: 0.2, crackle: 26 })],
  frost: [tone(110, 48, 0.5, 0.45), air('band', 1700, 700, 1, 0.8, { attack: 0.04 }), tone(1860, 1790, 0.8, 0.09, { at: 0.08 })],
  storm: [tone(105, 42, 0.7, 0.45), air('low', 1900, 260, 1.4, 0.9, { at: 0.05 }), air('band', 3000, 1400, 0.7, 0.8, { crackle: 90 })],
  sonic: [tone(150, 48, 0.9, 0.7), air('low', 1300, 180, 1.2, 1), tone(130, 48, 0.7, 0.45, { at: 0.13 }), tone(115, 48, 0.6, 0.35, { at: 0.26 })],
  ooze: [air('low', 760, 260, 1.1, 0.9, { attack: 0.06 }), tone(105, 60, 0.6, 0.4, { wobble: 11 })],
  holy: [tone(392, 392, 1.25, 0.2, { attack: 0.02 }), tone(588, 588, 1.1, 0.14, { attack: 0.03 }), tone(98, 49, 0.6, 0.5)],
  shadow: [tone(130, 62, 1.2, 0.6, { wave: 'triangle', wobble: 5 }), air('low', 700, 170, 1.3, 0.9, { attack: 0.08 }), tone(311, 185, 1, 0.2, { attack: 0.1, wobble: 4 })],
  arcane: [tone(130, 60, 0.6, 0.4), tone(523, 262, 0.8, 0.3, { attack: 0.02 }), air('band', 1500, 600, 0.9, 0.5, { attack: 0.03 })],
};

const RING = [tone(2093, 2070, 0.34, 0.12), tone(3322, 3290, 0.26, 0.08), tone(4870, 4820, 0.18, 0.05)];

/** The layers of a sound. Nothing here is recorded: it is all described in numbers. */
export function layersOf({ moment, element, weapon, strong }: FxCue): readonly Part[] {
  switch (moment) {
    case 'swing':
      if (weapon === 'club') return [air('low', 380, 900, 0.2, 0.75, { attack: 0.09 })];
      if (weapon === 'point') return [air('band', 2200, 4200, 0.12, 0.6, { attack: 0.035 })];
      return [air('band', 1100, 3300, 0.2, 0.7, { attack: 0.07 }), ...(element === 'steel' ? [] : LAUNCH[element])];
    case 'launch':
      return weapon === 'arrow' ? [tone(235, 118, 0.11, 0.5, { wave: 'triangle' }), air('band', 2600, 1500, 0.22, 0.45, { attack: 0.02 })] : LAUNCH[element];
    case 'hit': {
      if (weapon === 'club') return [tone(185, 70, 0.22, 0.75), air('low', 1300, 300, 0.2, 0.9), air('band', 1100, 700, 0.07, 0.5), ...(strong ? [tone(76, 32, 0.4, 0.5, { at: 0.03 })] : [])];
      if (weapon === 'arrow') return [tone(205, 82, 0.12, 0.65), air('band', 1500, 800, 0.06, 0.7), tone(330, 300, 0.16, 0.1, { wobble: 38 })];
      return [...HIT[element], ...(element === 'steel' ? RING : []), ...(strong ? [tone(88, 34, 0.42, 0.6)] : [])];
    }
    case 'area':
      return [...BODY[element], ...HIT[element]];
    case 'heal':
      return [523, 659, 784, 1047].map((pitch, i) => tone(pitch, pitch, 0.62 - i * 0.04, 0.2 - i * 0.03, { at: i * 0.075, attack: 0.02 }));
    case 'shield':
      return [tone(392, 392, 0.5, 0.2, { attack: 0.03 }), tone(588, 588, 0.5, 0.15, { at: 0.07, attack: 0.03 }), air('band', 2400, 3400, 0.3, 0.12, { attack: 0.08 })];
    case 'teleport':
      return [air('band', 700, 3600, 0.34, 0.6, { attack: 0.2 }), tone(300, 900, 0.34, 0.16, { attack: 0.18 }), air('low', 1600, 300, 0.4, 0.5, { at: 0.34 }), tone(880, 440, 0.4, 0.14, { at: 0.34 })];
  }
}

const LEVEL: Record<FxMoment, number> = { swing: 0.34, launch: 0.42, hit: 0.7, area: 0.95, heal: 0.45, shield: 0.4, teleport: 0.45 };

/** Draws the sound, sample by sample. The same cue always gives the same samples. */
export function renderCue(cue: FxCue, rate: number): Float32Array<ArrayBuffer> {
  const layers = layersOf(cue);
  const length = Math.max(...layers.map((layer) => (layer.at ?? 0) + layer.length));
  const samples = new Float32Array(Math.ceil((length + 0.01) * rate));
  layers.forEach((layer, index) => {
    const start = Math.round((layer.at ?? 0) * rate);
    const count = Math.floor(layer.length * rate);
    const attack = layer.attack ?? 0.003;
    const { from, to = from } = layer;
    let phase = 0;
    let low = 0;
    let band = 0;
    let seed = 7919 * (index + 1);
    let spark = 0;
    let peak = 0;
    const layerSamples = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const t = i / rate;
      const u = i / count;
      const pitch = from * (to / from) ** u;
      // Falls by 40 dB over what follows the attack, and reaches zero at the end.
      const envelope = Math.min(1, t / attack) * Math.exp(-4.6 * clamp01((t - attack) / Math.max(0.001, layer.length - attack))) * Math.min(1, (count - i) / (0.02 * rate));
      let value: number;
      if ('wave' in layer) {
        phase += (pitch * (1 + (layer.wobble ? 0.09 * Math.sin(2 * Math.PI * layer.wobble * t) : 0))) / rate;
        const turn = phase - Math.floor(phase);
        value = layer.wave === 'sine' ? Math.sin(2 * Math.PI * turn) : layer.wave === 'triangle' ? 1 - 4 * Math.abs(turn - 0.5) : 2 * turn - 1;
      } else {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const white = seed / 2147483648 - 1;
        // A state variable filter: one pass gives the low, band and high parts.
        const f = 2 * Math.sin(Math.PI * Math.min(0.16, pitch / rate));
        low += f * band;
        const high = white - low - 0.9 * band;
        band += f * high;
        value = (layer.band === 'low' ? low : layer.band === 'band' ? band : high) * 0.9;
        if (layer.crackle) {
          if ((seed >>> 8) / 16777216 < layer.crackle / rate) spark = 1;
          spark *= Math.exp(-1 / (0.006 * rate));
          value *= 0.15 + 1.9 * spark;
        }
      }
      const sample = value * envelope;
      layerSamples[i] = sample;
      peak = Math.max(peak, Math.abs(sample));
    }
    // Filters swallow most of the noise: level each layer, so `gain` means the same for all.
    const level = peak > 0 ? layer.gain / peak : 0;
    for (let i = 0; i < count; i++) samples[start + i] = (samples[start + i] ?? 0) + (layerSamples[i] ?? 0) * level;
  });
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  const scale = peak > 0 ? LEVEL[cue.moment] * (cue.strong ? 1 : 0.88) / peak : 0;
  for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] ?? 0) * scale;
  return samples;
}

/** Enough for every sound here, and half the work of the usual rate. */
const SAMPLE_RATE = 24_000;
const MAX_VOICES = 10;
/** Several of the same at once are one sound. */
const REPEAT_MS = 45;

/** Plays the cues. An unavailable or blocked output stays silent and never delays an effect. */
export class FxAudio {
  private context: AudioContext | undefined;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly last = new Map<string, number>();
  private voices = 0;
  /** 0 to 100. */
  volume = 0;

  play(cue: FxCue): void {
    if (this.volume <= 0 || this.voices >= MAX_VOICES || typeof AudioContext === 'undefined' || document.hidden) return;
    const key = cueKey(cue);
    const now = performance.now();
    if (now - (this.last.get(key) ?? -Infinity) < REPEAT_MS) return;
    this.last.set(key, now);
    try {
      const context = this.context ??= new AudioContext({ latencyHint: 'interactive' });
      if (context.state === 'suspended') {
        void context.resume().catch(() => {});
        // Without any gesture yet the browser holds the sound: drop it, do not play it late.
        if (!navigator.userActivation.hasBeenActive) return;
      }
      let buffer = this.buffers.get(key);
      if (!buffer) {
        const samples = renderCue(cue, SAMPLE_RATE);
        buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
        buffer.copyToChannel(samples, 0);
        this.buffers.set(key, buffer);
      }
      const voice = context.createBufferSource();
      voice.buffer = buffer;
      // No two blows sound exactly alike.
      voice.playbackRate.value = 0.94 + 0.12 * Math.random();
      const gain = context.createGain();
      gain.gain.value = 0.55 * (this.volume / 100);
      voice.connect(gain).connect(context.destination);
      voice.onended = () => { this.voices--; };
      voice.start();
      this.voices++;
    } catch { /* No audio device: the effect goes on in silence. */ }
  }
}

export const fxAudio = new FxAudio();
