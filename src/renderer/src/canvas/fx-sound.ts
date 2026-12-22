import type { EffectSound } from '../../../shared/map-effect';
import { bundledBytes } from '../dice/native/media';
import { MAX_SOUND_SECONDS } from '../../../shared/map-effect';
import { noise } from './fx-brush';
import type { FxElement } from './fx-elements';
import { RECORDED_FILES, type Recording, recordingOf } from './fx-recordings';

/**
 * `swing`: a blade or club through the air. `launch`: something leaves the
 * caster or the bow. `hit`: it lands. `area`: an area breaks out. `crush` and
 * `approach` only add to others: a critical hit, and what flies to an area.
 */
export type FxMoment = 'swing' | 'launch' | 'hit' | 'area' | 'heal' | 'shield' | 'teleport' | 'crush' | 'approach';
export interface FxCue {
  moment: FxMoment;
  element: FxElement;
  /** The weapon behind a blow or a shot, when it is not magic. */
  weapon?: 'blade' | 'point' | 'club' | 'arrow';
  strong?: boolean;
  /** Chosen in a design: another source, and how it is played. */
  sound?: EffectSound;
}

export const cueKey = ({ moment, element, weapon, strong, sound }: FxCue): string =>
  [moment, element, weapon ?? '', strong ? 'strong' : '', ...(sound ? [JSON.stringify(sound)] : [])].join(':');

interface Layer {
  /** Seconds. The sound falls to silence at the end of `length`. */
  at?: number;
  length: number;
  attack?: number;
  gain: number;
  /** Hertz: the pitch of a tone, or the center of filtered noise. It slides from one to the other. */
  from: number;
  to?: number;
  /** Saturation: thicker and denser, with overtones that small speakers can play. */
  drive?: number;
  /** How far it falls: low values hold, high ones snap. */
  fall?: number;
  /** -1 (left) to 1 (right). */
  pan?: number;
}
interface Tone extends Layer { wave: 'sine' | 'triangle' | 'saw'; wobble?: number }
interface Breath extends Layer {
  band: 'low' | 'band' | 'high';
  /** Bursts a second, for embers and discharges. */
  crackle?: number;
  /** Uneven swelling, a few times a second, for what rolls or burns. */
  flutter?: number;
}
type Part = Tone | Breath;

const tone = (from: number, to: number, length: number, gain: number, more: Partial<Tone> = {}): Tone => ({ wave: 'sine', from, to, length, gain, ...more });
const air = (band: Breath['band'], from: number, to: number, length: number, gain: number, more: Partial<Breath> = {}): Breath => ({ band, from, to, length, gain, ...more });

/** Many small tones scattered in time, pitch and space: shards, bubbles, glitter. */
function scatter(count: number, span: number, [low, high]: readonly [number, number], length: number, gain: number, seed: number, bend = 1, start = 0): Tone[] {
  return Array.from({ length: count }, (_, i) => {
    const pitch = low * (high / low) ** noise(seed + i * 3);
    const when = noise(seed + i * 5) ** 1.5;
    return tone(pitch, pitch * bend, length * (0.5 + noise(seed + i * 7)), gain * (1 - 0.6 * when), { at: start + span * when, pan: noise(seed + i * 11) * 1.8 - 0.9 });
  });
}
/** Lumps of something breaking and falling. */
const rubble = (count: number, span: number, pitch: number, gain: number, seed: number, start = 0): Breath[] =>
  Array.from({ length: count }, (_, i) => air('band', pitch * (0.6 + noise(seed + i * 3)), pitch * 0.5, 0.05 + 0.1 * noise(seed + i * 5), gain * (1 - 0.7 * (i / count)), {
    at: start + span * ((i + noise(seed + i * 7)) / count), pan: noise(seed + i * 11) * 1.6 - 0.8, drive: 2,
  }));
/** Struck metal rings in these uneven proportions. */
const bell = (pitch: number, length: number, gain: number, at = 0): Tone[] =>
  [[1, 1, 1], [2.01, 0.55, 0.8], [2.76, 0.4, 0.62], [4.07, 0.22, 0.45], [5.43, 0.14, 0.32]].map(([ratio = 1, loud = 1, long = 1], i) =>
    tone(pitch * ratio, pitch * ratio * 0.998, length * long, gain * loud, { at, pan: (i % 2 ? 1 : -1) * 0.25 }));

/**
 * What makes something sound big: a crack that starts it, a falling body
 * thick enough to be felt, the blast opening, and a roll that stays behind.
 */
const blast = (size: number, bright: number, weight = 1): Part[] => [
  air('high', 3000, 2200, 0.035, 0.6 * weight, { drive: 3 }),
  air('band', 1900 * bright, 700, 0.15, 0.85 * weight, { drive: 3 }),
  tone(230, 54, 0.55 * size, 0.62 * weight, { drive: 3, fall: 3.4 }),
  tone(125, 46, 0.85 * size, 0.28 * weight, { at: 0.03, drive: 2.4, fall: 3 }),
  air('low', 3400 * bright, 420, 0.85 * size, weight, { drive: 2.2, fall: 3.4 }),
  air('low', 1100, 240, 1.5 * size, 0.7 * weight, { at: 0.06, attack: 0.09, drive: 1.6, fall: 3.2, flutter: 9 }),
  air('low', 420, 150, 2.1 * size, 0.32 * weight, { at: 0.18, attack: 0.22, drive: 1.5, fall: 2.8, flutter: 6 }),
];

const LAUNCH: Record<FxElement, readonly Part[]> = {
  steel: [air('band', 1600, 700, 0.16, 0.5, { attack: 0.02 })],
  fire: [air('low', 350, 1700, 0.46, 0.9, { attack: 0.07, drive: 1.6, flutter: 14 }), tone(120, 70, 0.3, 0.25, { drive: 2 }), air('band', 2800, 2000, 0.4, 0.22, { at: 0.04, crackle: 40 })],
  frost: [tone(1500, 2500, 0.36, 0.12, { attack: 0.03, pan: -0.3 }), tone(2250, 3300, 0.3, 0.08, { attack: 0.05, pan: 0.3 }), air('high', 5200, 6500, 0.34, 0.14, { attack: 0.05 }), ...scatter(6, 0.28, [2600, 5200], 0.12, 0.07, 31)],
  storm: [air('band', 2600, 3800, 0.3, 0.8, { crackle: 60, drive: 1.6 }), tone(900, 240, 0.18, 0.12, { wave: 'saw' }), tone(110, 118, 0.28, 0.16, { wave: 'saw', drive: 2 })],
  sonic: [tone(190, 80, 0.36, 0.5, { attack: 0.03, drive: 2 }), air('low', 700, 220, 0.34, 0.45, { attack: 0.03 })],
  ooze: [tone(240, 420, 0.3, 0.35, { wobble: 19 }), air('low', 700, 380, 0.24, 0.4, { attack: 0.03 }), ...scatter(4, 0.2, [260, 520], 0.09, 0.2, 47, 1.7)],
  holy: [tone(660, 660, 0.55, 0.16, { attack: 0.07, pan: -0.3 }), tone(993, 993, 0.5, 0.12, { attack: 0.09, pan: 0.3 }), tone(1320, 1320, 0.45, 0.07, { attack: 0.1 }), air('high', 5200, 6800, 0.4, 0.06, { attack: 0.12 })],
  shadow: [tone(196, 110, 0.5, 0.34, { wave: 'triangle', attack: 0.06, wobble: 7, drive: 1.8 }), tone(203, 114, 0.5, 0.2, { attack: 0.08 }), air('low', 800, 260, 0.48, 0.42, { attack: 0.1, flutter: 8 })],
  arcane: [tone(420, 1050, 0.3, 0.22, { attack: 0.02, pan: -0.2 }), tone(633, 1580, 0.28, 0.1, { attack: 0.03, pan: 0.3 }), air('band', 1800, 3000, 0.26, 0.16, { attack: 0.04 }), ...scatter(5, 0.22, [1400, 3200], 0.1, 0.07, 59)],
};
/** What flies to an area is bigger, and grows until it arrives. */
const APPROACH: readonly Part[] = [air('low', 420, 1700, 0.62, 0.8, { attack: 0.36, drive: 1.8, flutter: 11 }), tone(110, 190, 0.6, 0.35, { attack: 0.34, drive: 2 })];

/** The weight a critical hit adds. */
const CRUSH: readonly Part[] = [tone(210, 62, 0.45, 0.42, { drive: 3, fall: 3.6 }), air('band', 1500, 600, 0.12, 0.65, { drive: 3 }), air('low', 700, 140, 0.7, 0.3, { at: 0.04, attack: 0.05, flutter: 8 })];

const HIT: Record<FxElement, readonly Part[]> = {
  steel: [air('high', 3000, 2400, 0.02, 0.4), tone(190, 82, 0.15, 0.42, { drive: 2 }), air('band', 2600, 1200, 0.1, 0.5, { drive: 2 })],
  fire: [air('band', 1900, 800, 0.08, 0.5, { drive: 2.5 }), tone(190, 66, 0.34, 0.42, { drive: 2.6 }), air('low', 2300, 320, 0.6, 0.95, { drive: 1.8, flutter: 13 }), air('band', 3200, 2200, 0.62, 0.32, { at: 0.06, crackle: 34 })],
  frost: [air('high', 4200, 5600, 0.12, 0.42, { drive: 2 }), tone(180, 80, 0.15, 0.32, { drive: 2 }), tone(2380, 2300, 0.42, 0.13), ...scatter(11, 0.3, [2100, 6200], 0.2, 0.15, 71)],
  storm: [air('high', 3000, 2400, 0.03, 0.5, { drive: 3 }), air('band', 3400, 1500, 0.4, 0.95, { crackle: 80, drive: 2 }), tone(200, 66, 0.3, 0.3, { drive: 2.6 }), tone(1500, 180, 0.12, 0.14, { wave: 'saw' }), air('low', 700, 160, 0.5, 0.35, { at: 0.05, attack: 0.04, flutter: 15 })],
  sonic: [air('band', 1400, 600, 0.06, 0.45, { drive: 3 }), tone(210, 62, 0.48, 0.65, { drive: 2.6 }), air('low', 1500, 240, 0.52, 0.8, { drive: 1.8 }), tone(170, 62, 0.38, 0.35, { at: 0.12, drive: 2 })],
  ooze: [air('low', 1300, 320, 0.3, 0.75, { drive: 1.8 }), tone(300, 110, 0.24, 0.42, { wobble: 24 }), ...scatter(7, 0.32, [220, 620], 0.1, 0.26, 83, 1.8, 0.04), air('high', 4600, 3400, 0.55, 0.12, { at: 0.06, attack: 0.04, flutter: 9 })],
  holy: [tone(196, 92, 0.24, 0.32, { drive: 2 }), ...bell(784, 0.95, 0.24), ...bell(1176, 0.75, 0.12, 0.03), air('high', 5000, 7000, 0.45, 0.09, { attack: 0.03 })],
  shadow: [tone(170, 78, 0.6, 0.48, { wave: 'triangle', wobble: 9, drive: 2 }), tone(177, 81, 0.6, 0.24), air('low', 900, 220, 0.62, 0.65, { attack: 0.02, flutter: 8 }), tone(311, 207, 0.5, 0.2, { attack: 0.05, pan: -0.4 }), tone(329, 219, 0.5, 0.13, { attack: 0.07, pan: 0.4 })],
  arcane: [air('band', 2800, 1400, 0.16, 0.36, { drive: 2 }), tone(980, 330, 0.28, 0.28), tone(1470, 495, 0.24, 0.13, { pan: 0.3 }), tone(190, 82, 0.22, 0.3, { drive: 2.2 }), ...scatter(8, 0.3, [1100, 3500], 0.16, 0.1, 97)],
};

/** An area: the blast, and the matter that fills it. */
const AREA: Record<FxElement, readonly Part[]> = {
  steel: [...blast(0.9, 0.7, 0.85), ...rubble(14, 1.1, 900, 0.5, 5, 0.08)],
  fire: [
    ...blast(1.15, 1.15),
    // The ball of fire opens, breathes in once and burns out.
    air('low', 700, 1900, 0.5, 0.6, { at: 0.07, attack: 0.16, drive: 2, flutter: 12, pan: -0.35 }),
    air('low', 1700, 420, 1.3, 0.55, { at: 0.24, attack: 0.12, drive: 1.6, flutter: 10, pan: 0.35, fall: 3.4 }),
    air('band', 2600, 1700, 1.9, 0.3, { at: 0.25, attack: 0.08, crackle: 24, fall: 3 }), air('band', 3600, 2600, 1.6, 0.16, { at: 0.4, crackle: 13, fall: 2.6, pan: 0.5 }),
    ...rubble(7, 0.9, 520, 0.28, 11, 0.3),
  ],
  frost: [...blast(0.75, 1, 0.5), air('band', 1900, 800, 1.1, 0.5, { at: 0.03, attack: 0.05, flutter: 7 }), ...scatter(30, 1, [1500, 6400], 0.34, 0.2, 13, 1, 0.03), air('high', 5200, 7000, 1.3, 0.09, { at: 0.1, attack: 0.2 })],
  storm: [
    ...blast(1.1, 1.3, 0.75),
    // Thunder never strikes once: the crack tears, then rolls away.
    air('band', 3200, 1700, 0.55, 0.8, { crackle: 95, drive: 2.4 }), air('band', 2200, 800, 0.12, 0.6, { at: 0.075, drive: 3, pan: -0.5 }), air('band', 1700, 600, 0.16, 0.5, { at: 0.17, drive: 3, pan: 0.5 }),
    air('low', 420, 110, 2, 0.5, { at: 0.35, attack: 0.18, drive: 1.6, flutter: 5, fall: 2.6 }),
  ],
  sonic: [...blast(1.05, 0.75), tone(150, 46, 0.7, 0.55, { at: 0.13, drive: 2.6, pan: -0.3 }), tone(130, 44, 0.7, 0.42, { at: 0.27, drive: 2.4, pan: 0.3 }), air('low', 1300, 220, 0.6, 0.45, { at: 0.13, drive: 2 }), air('low', 1000, 200, 0.6, 0.35, { at: 0.27, drive: 2 })],
  ooze: [...blast(0.7, 0.6, 0.5), air('low', 900, 300, 1.3, 0.6, { at: 0.05, attack: 0.08, flutter: 11 }), ...scatter(24, 1.2, [170, 640], 0.13, 0.3, 17, 1.8, 0.06), air('high', 4300, 3200, 1.5, 0.12, { at: 0.12, attack: 0.15, flutter: 7 })],
  holy: [...blast(0.8, 0.9, 0.4), ...bell(392, 2.2, 0.36), ...bell(588, 1.9, 0.22, 0.04), ...bell(784, 1.6, 0.15, 0.08), tone(1176, 1180, 1.4, 0.07, { at: 0.1, attack: 0.25, wobble: 5 }), air('high', 5200, 7200, 1.2, 0.07, { attack: 0.15 })],
  shadow: [
    ...blast(0.95, 0.55, 0.55), tone(116, 58, 1.9, 0.4, { wave: 'triangle', wobble: 4, drive: 2, fall: 3 }), tone(121, 61, 1.9, 0.28, { attack: 0.1, fall: 3 }),
    tone(311, 185, 1.5, 0.16, { attack: 0.2, wobble: 4, pan: -0.5 }), tone(329, 175, 1.5, 0.14, { attack: 0.25, wobble: 3, pan: 0.5 }), air('band', 1100, 500, 1.6, 0.3, { at: 0.1, attack: 0.3, flutter: 7 }),
  ],
  arcane: [...blast(0.85, 1, 0.5), tone(1046, 262, 0.9, 0.26, { pan: -0.3 }), tone(1570, 393, 0.8, 0.14, { pan: 0.3 }), ...scatter(22, 1, [780, 3600], 0.3, 0.15, 23, 1, 0.05), air('band', 1500, 600, 1, 0.35, { attack: 0.03, flutter: 9 })],
};

const RING = [...bell(1970, 0.5, 0.13), tone(3322, 3290, 0.3, 0.06), air('high', 5200, 4200, 0.12, 0.12, { at: 0.01 })];

/** The layers of a sound. Nothing here is recorded: it is all described in numbers. */
export function layersOf({ moment, element, weapon, strong }: FxCue): readonly Part[] {
  switch (moment) {
    case 'swing':
      if (weapon === 'club') return [air('low', 380, 1000, 0.22, 0.75, { attack: 0.1 }), air('band', 700, 1300, 0.18, 0.2, { attack: 0.09 })];
      if (weapon === 'point') return [air('band', 2200, 4200, 0.12, 0.6, { attack: 0.035 }), air('high', 4000, 6000, 0.09, 0.15, { attack: 0.03 })];
      return [air('band', 1100, 3300, 0.2, 0.65, { attack: 0.07, pan: -0.3 }), air('band', 900, 2500, 0.2, 0.35, { at: 0.02, attack: 0.08, pan: 0.4 }), ...(element === 'steel' ? [tone(2900, 3050, 0.22, 0.05, { attack: 0.06 })] : LAUNCH[element])];
    case 'launch':
      if (weapon === 'arrow') return [tone(235, 118, 0.13, 0.5, { wave: 'triangle', drive: 1.6 }), tone(470, 300, 0.08, 0.16, { wobble: 45 }), air('band', 2600, 1500, 0.24, 0.42, { at: 0.01, attack: 0.02 }), air('high', 4200, 3000, 0.02, 0.2)];
      return strong ? [...LAUNCH[element], ...APPROACH] : LAUNCH[element];
    case 'approach':
      return APPROACH;
    case 'crush':
      return CRUSH;
    case 'hit': {
      const crush = strong ? CRUSH : [];
      if (weapon === 'club') return [air('band', 1300, 700, 0.07, 0.6, { drive: 3 }), tone(185, 62, 0.26, 0.8, { drive: 2.6 }), air('low', 1500, 280, 0.24, 0.8, { drive: 2 }), ...rubble(3, 0.16, 800, 0.22, 29, 0.05), ...crush];
      if (weapon === 'arrow') return [tone(205, 82, 0.13, 0.6, { drive: 2 }), air('band', 1500, 800, 0.06, 0.65, { drive: 2 }), tone(330, 300, 0.24, 0.13, { wobble: 34 }), air('high', 4000, 3000, 0.02, 0.25), ...crush];
      return [...HIT[element], ...(element === 'steel' ? RING : []), ...crush];
    }
    case 'area':
      return AREA[element];
    case 'heal':
      return [...[523, 659, 784, 1047].flatMap((pitch, i) => [
        tone(pitch, pitch, 0.8 - i * 0.04, 0.18 - i * 0.03, { at: i * 0.075, attack: 0.02, pan: i % 2 ? 0.4 : -0.4 }), tone(pitch * 1.004, pitch * 1.004, 0.7, 0.08, { at: i * 0.075, attack: 0.03, pan: i % 2 ? -0.3 : 0.3 }),
      ]), ...scatter(8, 0.6, [2093, 4186], 0.2, 0.035, 37, 1, 0.1), air('high', 5000, 7000, 0.6, 0.03, { attack: 0.2 })];
    case 'shield':
      return [tone(392, 392, 0.6, 0.18, { attack: 0.03, pan: -0.3 }), tone(588, 588, 0.6, 0.14, { at: 0.07, attack: 0.03, pan: 0.3 }), tone(196, 196, 0.5, 0.12, { attack: 0.05 }), air('band', 2400, 3400, 0.36, 0.12, { attack: 0.08 }), ...scatter(5, 0.3, [1176, 2352], 0.2, 0.04, 41, 1, 0.1)];
    case 'teleport':
      return [air('band', 700, 3600, 0.34, 0.55, { attack: 0.2, pan: -0.4 }), tone(300, 900, 0.34, 0.16, { attack: 0.18, pan: -0.3 }), air('low', 1600, 300, 0.45, 0.5, { at: 0.34, pan: 0.4, drive: 1.6 }), tone(880, 440, 0.45, 0.14, { at: 0.34, pan: 0.3 }), ...scatter(8, 0.5, [1200, 3400], 0.18, 0.06, 43, 1, 0.3)];
  }
}

const LEVEL: Record<FxMoment, number> = { swing: 0.34, launch: 0.38, hit: 0.56, area: 0.98, heal: 0.38, shield: 0.4, teleport: 0.45, crush: 0.5, approach: 0.4 };
/** How much of the room answers: a blow is close, a blast fills the place. */
export const ROOM: Record<FxMoment, number> = { swing: 0.05, launch: 0.14, hit: 0.16, area: 0.42, heal: 0.4, shield: 0.32, teleport: 0.4, crush: 0.16, approach: 0.14 };

export type Stereo = readonly [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

function drawLayer(layer: Part, rate: number, seed: number): Float32Array {
  const count = Math.floor(layer.length * rate);
  const out = new Float32Array(count);
  const attack = layer.attack ?? 0.002;
  const { from, to = from, drive = 0, fall = 4.6 } = layer;
  const slide = (to / from) ** (1 / count);
  // The envelope falls by the same factor at every step.
  const decay = Math.exp(-fall / Math.max(1, (layer.length - attack) * rate));
  const attackEnd = attack * rate;
  let pitch = from;
  let body = 1;
  let phase = 0;
  let low = 0;
  let band = 0;
  let spark = 0;
  let swell = 1;
  let aim = 1;
  let peak = 0;
  const cool = Math.exp(-1 / (0.006 * rate));
  const breath = 'wave' in layer ? undefined : layer;
  const flutterEvery = breath?.flutter ? Math.floor(rate / breath.flutter) : 0;
  for (let i = 0; i < count; i++) {
    let value: number;
    if (breath === undefined) {
      const { wave, wobble } = layer as Tone;
      phase += (wobble ? pitch * (1 + 0.09 * Math.sin((2 * Math.PI * wobble * i) / rate)) : pitch) / rate;
      const turn = phase - Math.floor(phase);
      value = wave === 'sine' ? Math.sin(2 * Math.PI * turn) : wave === 'triangle' ? 1 - 4 * Math.abs(turn - 0.5) : 2 * turn - 1;
    } else {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      // A state variable filter: one pass gives the low, band and high parts.
      const f = 2 * Math.sin(Math.PI * Math.min(0.16, pitch / rate));
      low += f * band;
      const high = seed / 2147483648 - 1 - low - 0.9 * band;
      band += f * high;
      value = breath.band === 'low' ? low : breath.band === 'band' ? band : high;
      if (breath.crackle) {
        if ((seed >>> 8) / 16777216 < breath.crackle / rate) spark = 0.4 + 0.6 * ((seed & 255) / 255);
        spark *= cool;
        value *= 0.1 + 2 * spark;
      }
      if (flutterEvery) {
        if (i % flutterEvery === 0) aim = 0.45 + 0.85 * ((seed >>> 16) / 65535);
        swell += (aim - swell) * (4 / flutterEvery);
        value *= swell;
      }
    }
    if (i >= attackEnd) body *= decay;
    const sample = value * body * Math.min(1, i / attackEnd) * Math.min(1, (count - i) / (0.02 * rate));
    out[i] = sample;
    peak = Math.max(peak, Math.abs(sample));
    pitch *= slide;
  }
  if (peak === 0) return out;
  // Filters swallow most of the noise: level each layer, so `gain` means the same for all.
  const top = drive ? Math.tanh(drive) : 1;
  for (let i = 0; i < count; i++) {
    const sample = (out[i] ?? 0) / peak;
    out[i] = (drive ? Math.tanh(sample * drive) / top : sample) * layer.gain;
  }
  return out;
}

/** Draws the sound in stereo, sample by sample. The same cue and take always give the same samples. */
export function renderCue(cue: FxCue, rate: number, take = 0): Stereo {
  // Another take is the same event with every layer slightly elsewhere.
  const layers = layersOf(cue).map((layer, i): Part => (take === 0 ? layer
    : { ...layer, at: (layer.at ?? 0) * (0.9 + 0.2 * noise(take * 50 + i)), from: layer.from * (0.95 + 0.1 * noise(take * 70 + i)), gain: layer.gain * (0.85 + 0.3 * noise(take * 90 + i)) }));
  const length = Math.max(...layers.map((layer) => (layer.at ?? 0) + layer.length));
  const size = Math.ceil((length + 0.01) * rate);
  const left = new Float32Array(size);
  const right = new Float32Array(size);
  layers.forEach((layer, index) => {
    const start = Math.round((layer.at ?? 0) * rate);
    const seed = 7919 * (index + 1) + 104_729 * take;
    const samples = drawLayer(layer, rate, seed);
    // Noise of some length is different in each ear: that is what makes it wide.
    const other = !('wave' in layer) && layer.length > 0.25 && layer.pan === undefined ? drawLayer(layer, rate, seed + 15_485_863) : samples;
    const pan = ((layer.pan ?? 0) + 1) * (Math.PI / 4);
    const toLeft = Math.cos(pan) * Math.SQRT2;
    const toRight = Math.sin(pan) * Math.SQRT2;
    for (let i = 0; i < samples.length; i++) {
      left[start + i] = (left[start + i] ?? 0) + (samples[i] ?? 0) * toLeft;
      right[start + i] = (right[start + i] ?? 0) + (other[i] ?? 0) * toRight;
    }
  });
  // The whole is glued by a last, gentle saturation, and leveled.
  let peak = 0;
  for (const side of [left, right]) for (const sample of side) peak = Math.max(peak, Math.abs(sample));
  const push = cue.moment === 'area' ? 1.9 : cue.moment === 'hit' ? 1.3 : 0.8;
  const level = (LEVEL[cue.moment] * (cue.strong ? 1 : 0.88)) / Math.tanh(push);
  for (const side of [left, right]) for (let i = 0; i < size; i++) side[i] = Math.tanh(((side[i] ?? 0) / (peak || 1)) * push) * level;
  return [left, right];
}

/** The echo of a stone hall: dense, wide, darker as it fades. */
export function renderRoom(rate: number): Stereo {
  const size = Math.floor(1.5 * rate);
  const side = (seed: number): Float32Array<ArrayBuffer> => {
    const out = new Float32Array(size);
    let dull = 0;
    for (let i = 0; i < size; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const u = i / size;
      dull += (seed / 2147483648 - 1 - dull) * (0.5 - 0.42 * u ** 0.5);
      out[i] = dull * Math.exp(-6 * u) * (1 - u) * Math.min(1, i / (0.012 * rate));
    }
    // A few early walls.
    for (const [at, gain] of [[0.017, 0.7], [0.029, 0.5], [0.043, 0.4]] as const) {
      const i = Math.floor((at + 0.004 * noise(seed % 997)) * rate);
      out[i] = (out[i] ?? 0) + gain;
    }
    return out;
  };
  return [side(4801), side(9203)];
}

/** Enough for every sound here, and half the work of the usual rate. */
const SAMPLE_RATE = 24_000;
/** Decoding for the recordings: all a small speaker plays, in less memory. */
const CLIP_RATE = 32_000;
/** Different takes of each sound, so a fight never repeats itself. */
const TAKES = 3;
const MAX_VOICES = 10;
/** Several of the same at once are one sound. */
const REPEAT_MS = 45;

/** A sound ready to layer: where it starts and what brings its peak to 1. */
interface Source { buffer: AudioBuffer; start: number; scale: number }

function measure(buffer: AudioBuffer): Source {
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) for (const sample of buffer.getChannelData(channel)) peak = Math.max(peak, Math.abs(sample));
  const first = buffer.getChannelData(0).findIndex((sample) => Math.abs(sample) >= peak * 0.04);
  return { buffer, start: Math.max(0, first / buffer.sampleRate - 0.004), scale: peak > 0 ? 1 / peak : 0 };
}

/** Reads an audio file of the campaign. Fails if it is missing or this app cannot play it. */
export async function decodeImported(sha256: string): Promise<AudioBuffer> {
  const response = await fetch('vtt-asset://' + sha256);
  if (!response.ok) throw new Error('Missing sound');
  return new OfflineAudioContext(1, 1, CLIP_RATE).decodeAudioData(await response.arrayBuffer());
}

/** Plays the cues. An unavailable or blocked output stays silent and never delays an effect. */
export class FxAudio {
  private context: AudioContext | undefined;
  private dry: GainNode | undefined;
  private room: ConvolverNode | undefined;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly sources = new Map<string, Source>();
  private loading: Promise<void> | undefined;
  private readonly importing = new Set<string>();
  private readonly last = new Map<string, number>();
  private readonly turn = new Map<string, number>();
  private voices = 0;
  /** 0 to 100. */
  volume = 0;

  private open(): AudioContext {
    if (this.context) return this.context;
    const context = new AudioContext({ latencyHint: 'interactive' });
    // Several at once are held together instead of clipping.
    const glue = context.createDynamicsCompressor();
    glue.threshold.value = -14;
    glue.ratio.value = 4;
    glue.attack.value = 0.004;
    glue.release.value = 0.22;
    glue.connect(context.destination);
    this.dry = context.createGain();
    this.dry.connect(glue);
    this.room = context.createConvolver();
    this.room.buffer = this.bufferOf(context, renderRoom(SAMPLE_RATE), context.sampleRate);
    this.room.connect(glue);
    this.context = context;
    return context;
  }

  /** The echo must have the rate of the output; the sounds are converted as they play. */
  private bufferOf(context: AudioContext, [left, right]: Stereo, rate = SAMPLE_RATE): AudioBuffer {
    const size = Math.floor((left.length * rate) / SAMPLE_RATE);
    const buffer = context.createBuffer(2, size, rate);
    [left, right].forEach((side, channel) => {
      if (rate === SAMPLE_RATE) { buffer.copyToChannel(side, channel); return; }
      const out = buffer.getChannelData(channel);
      for (let i = 0; i < size; i++) {
        const at = (i * SAMPLE_RATE) / rate;
        const whole = Math.floor(at);
        out[i] = (side[whole] ?? 0) + ((side[whole + 1] ?? 0) - (side[whole] ?? 0)) * (at - whole);
      }
    });
    return buffer;
  }

  private take(context: AudioContext, cue: FxCue, take: number): AudioBuffer {
    const key = cueKey(cue) + ':' + String(take);
    let buffer = this.buffers.get(key);
    if (!buffer) this.buffers.set(key, buffer = this.bufferOf(context, renderCue(cue, SAMPLE_RATE, take)));
    return buffer;
  }

  private nextTake(cue: FxCue): number { return (this.turn.get(cueKey(cue)) ?? 0) % TAKES; }

  /** Reads the recordings, one at a time. A missing one leaves its sound to the synthesized version. */
  load(): void {
    if (this.volume <= 0 || typeof OfflineAudioContext === 'undefined') return;
    this.loading ??= (async () => {
      const decoder = new OfflineAudioContext(1, 1, CLIP_RATE);
      for (const file of RECORDED_FILES) {
        try {
          this.sources.set(file, measure(await decoder.decodeAudioData(await bundledBytes(new URL('./fx-audio/' + file, document.baseURI).href))));
        } catch { /* The synthesized version covers for it. */ }
      }
    })();
  }

  /** Gets the imported sounds from this app or from the Host. One that fails is tried again the next time. */
  loadImported(hashes: readonly string[]): void {
    if (this.volume <= 0) return;
    for (const sha of hashes) {
      const key = 'asset:' + sha;
      if (this.sources.has(key) || this.importing.has(key)) continue;
      this.importing.add(key);
      void decodeImported(sha)
        .then((buffer) => { if (buffer.duration <= MAX_SOUND_SECONDS + 1) this.sources.set(key, measure(buffer)); }, () => {})
        .finally(() => { this.importing.delete(key); });
    }
  }

  private sourceOf(context: AudioContext, clip: string | FxCue, take: number): Source | undefined {
    if (typeof clip === 'string') return this.sources.get(clip);
    const key = cueKey(clip) + ':' + String(take);
    let source = this.sources.get(key);
    if (!source) this.sources.set(key, source = measure(this.take(context, clip, take)));
    return source;
  }

  /** Lays the parts of a recording over `output`. Returns the one that ends last, or nothing if a file is missing. */
  private layer(context: AudioContext, { level, parts }: Recording, take: number, output: GainNode, pitch: number): AudioBufferSourceNode | undefined {
    const ready = parts.map((part) => ({ part, source: this.sourceOf(context, part.clip, take) }));
    if (ready.some(({ source }) => !source)) return undefined;
    const now = context.currentTime;
    const turn = pitch * (0.96 + 0.08 * Math.random());
    let last: { voice: AudioBufferSourceNode; end: number } | undefined;
    for (const { part, source } of ready) {
      if (!source) continue;
      const rate = (part.rate ?? 1) * turn;
      const length = Math.min(part.cut ?? Infinity, (source.buffer.duration - source.start) / rate);
      const start = now + (part.at ?? 0);
      const voice = context.createBufferSource();
      voice.buffer = source.buffer;
      voice.playbackRate.value = rate;
      const gain = context.createGain();
      // A synthesized sound alone keeps the level it was drawn with.
      const loud = part.gain * (level === undefined && 'moment' in Object(part.clip) ? 1 : source.scale * (level ?? 1));
      gain.gain.setValueAtTime(loud, start);
      gain.gain.setValueAtTime(loud, start + Math.max(0, length - (part.fade ?? 0.08)));
      gain.gain.linearRampToValueAtTime(0, start + length);
      let node: AudioNode = voice;
      for (const [type, frequency] of [['lowpass', part.low], ['highpass', part.high]] as const) {
        if (frequency === undefined) continue;
        const filter = context.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        node = node.connect(filter);
      }
      const pan = context.createStereoPanner();
      pan.pan.value = part.pan ?? 0;
      node.connect(gain).connect(pan).connect(output);
      voice.start(start, source.start, length * rate);
      if (!last || start + length > last.end) last = { voice, end: start + length };
    }
    return last?.voice;
  }

  /** Draws the sounds of what is about to happen while the dice roll, a little at a time. */
  prepare(cues: readonly FxCue[]): void {
    if (this.volume <= 0 || typeof AudioContext === 'undefined' || typeof requestIdleCallback === 'undefined' || !navigator.userActivation.hasBeenActive) return;
    for (const cue of new Map(cues.map((each) => [cueKey(each), each])).values()) {
      requestIdleCallback(() => {
        try {
          const context = this.open();
          const take = this.nextTake(cue);
          const recording = recordingOf(cue);
          if (recording) for (const { clip } of recording.parts) this.sourceOf(context, clip, take);
          else this.take(context, cue, take);
        } catch { /* No audio device. */ }
      }, { timeout: 1000 });
    }
  }

  play(cue: FxCue): void {
    if (this.volume <= 0 || this.voices >= MAX_VOICES || typeof AudioContext === 'undefined' || document.hidden) return;
    const key = cueKey(cue);
    const now = performance.now();
    if (now - (this.last.get(key) ?? -Infinity) < REPEAT_MS) return;
    this.last.set(key, now);
    try {
      const context = this.open();
      if (context.state === 'suspended') {
        void context.resume().catch(() => {});
        // Without any gesture yet the browser holds the sound: drop it, do not play it late.
        if (!navigator.userActivation.hasBeenActive) return;
      }
      if (!this.dry || !this.room) return;
      const take = this.nextTake(cue);
      this.turn.set(key, (this.turn.get(key) ?? 0) + 1);
      const gain = context.createGain();
      const { sound } = cue;
      gain.gain.value = 0.55 * (this.volume / 100) * (sound?.volume ?? 1);
      const send = context.createGain();
      send.gain.value = ROOM[cue.moment] * (sound?.echo ?? 1);
      let output: AudioNode = gain;
      if (sound && sound.bass !== 1) {
        const shelf = context.createBiquadFilter();
        shelf.type = 'lowshelf';
        shelf.frequency.value = 190;
        shelf.gain.value = (sound.bass - 1) * 12;
        output = gain.connect(shelf);
      }
      output.connect(this.dry);
      output.connect(send).connect(this.room);
      const recording = recordingOf(cue);
      let voice = recording && this.layer(context, recording, take, gain, sound?.pitch ?? 1);
      if (!voice) {
        voice = context.createBufferSource();
        voice.buffer = this.take(context, cue, take);
        voice.playbackRate.value = 0.97 + 0.06 * Math.random();
        voice.connect(gain);
        voice.start();
      }
      this.voices++;
      voice.onended = () => {
        this.voices--;
        gain.disconnect();
        send.disconnect();
      };
    } catch { /* No audio device: the effect goes on in silence. */ }
  }
}

export const fxAudio = new FxAudio();
