import { EFFECT_MATTERS, MAX_SOUND_SECONDS } from '../../../shared/map-effect';
import type { FxCue } from './fx-sound';

/**
 * A layer of a recorded sound: a file of `public/fx-audio/`, or a synthesized
 * cue under it. Every source is leveled and starts at its first sound, so
 * `gain` and `at` mean the same for all.
 */
export interface Take {
  /** `asset:<sha256>` is an audio file imported into the campaign (note 0290). */
  clip: string | FxCue;
  gain: number;
  /** Seconds. `cut` is how long it is heard, `fade` how long it takes to leave. */
  at?: number;
  cut?: number;
  fade?: number;
  /** Speed and pitch together. */
  rate?: number;
  /** Keeps what is below `low` or above `high`, in hertz. */
  low?: number;
  high?: number;
  pan?: number;
}
export interface Recording {
  /** Absent for a synthesized sound alone, which is already leveled. */
  level?: number;
  parts: readonly Take[];
}

/** The low body under a blast. */
const body = (gain: number): Take => ({ clip: { moment: 'area', element: 'steel' }, gain, low: 420 });

/** The mixes the user chose by ear (note 0277). `level` brings each to the loudness of its synthesized version. */
const RECORDINGS: Readonly<Record<string, Recording>> = {
  'launch:frost': { level: 0.49, parts: [{ clip: 'gem.ogg', gain: 0.7, rate: 1.2 }, { clip: 'cold-air.ogg', gain: 0.5, high: 2500 }] },
  'hit:frost': { level: 2.2, parts: [{ clip: 'cold-snap.wav', gain: 1, fade: 0.4 }] },
  'area:frost': { level: 1.75, parts: [
    body(0.55), { clip: 'ice-crush-1.ogg', gain: 1, pan: -0.4 }, { clip: 'ice-crush-2.ogg', gain: 0.9, at: 0.1, rate: 0.8, pan: 0.4 },
    { clip: 'ice-crush-3.ogg', gain: 0.7, at: 0.35, rate: 0.7 }, { clip: 'spray-long.wav', gain: 0.25, at: 0.1, fade: 0.8 },
  ] },
  'launch:storm': { level: 1.9, parts: [{ clip: 'thunder-2.ogg', gain: 1, rate: 1.9, cut: 0.45, fade: 0.3 }, { clip: 'bang-1.ogg', gain: 0.5, rate: 1.3 }] },
  'hit:storm': { level: 1.23, parts: [
    { clip: 'thunder-1.ogg', gain: 1, rate: 1.3, cut: 1.3, fade: 0.8 }, { clip: 'bang-1.ogg', gain: 0.8 }, { clip: 'crack.ogg', gain: 0.4, at: 0.05, pan: 0.4 }, { clip: { moment: 'hit', element: 'storm' }, gain: 0.25 },
  ] },
  'area:storm': { level: 1.68, parts: [{ clip: 'thunder-2.ogg', gain: 1, cut: 3.6, fade: 1.4 }, { clip: { moment: 'area', element: 'storm' }, gain: 0.6 }] },
  'hit:fire': { level: 0.69, parts: [{ clip: 'flame-1.ogg', gain: 1 }, { clip: 'slam-1.ogg', gain: 0.7 }, { clip: 'flame-3.ogg', gain: 0.6, rate: 0.8 }] },
  'area:fire': { level: 1.05, parts: [{ clip: { moment: 'area', element: 'fire' }, gain: 1 }, { clip: 'cannon-1.ogg', gain: 0.6 }, { clip: 'flame-2.ogg', gain: 0.5, at: 0.12, rate: 0.8 }] },
  'hit:sonic': { level: 1.47, parts: [{ clip: 'cannon-2.ogg', gain: 1, rate: 0.85 }] },
  'area:sonic': { level: 1.35, parts: [
    { clip: 'bang-4.ogg', gain: 1, rate: 0.7 }, { clip: 'bang-3.ogg', gain: 0.8, at: 0.14, rate: 0.7, pan: -0.4 }, { clip: 'bang-2.ogg', gain: 0.7, at: 0.3, rate: 0.65, pan: 0.4 }, body(0.5),
  ] },
  'hit:ooze': { level: 1.29, parts: [{ clip: 'splash-1.ogg', gain: 0.9 }, { clip: 'slime-1.ogg', gain: 0.7, at: 0.02 }, { clip: 'spray-short.wav', gain: 0.35, at: 0.1, rate: 0.8 }] },
  'area:ooze': { level: 1.45, parts: [
    { clip: 'splash-2.ogg', gain: 1, rate: 0.8 }, { clip: 'slime-2.ogg', gain: 0.7, at: 0.06 }, { clip: 'bubbles.ogg', gain: 0.8, at: 0.2, cut: 1.6, fade: 0.9 },
    { clip: 'spray-long.wav', gain: 0.35, at: 0.15, rate: 0.8, fade: 0.9 }, body(0.35),
  ] },
  'launch:shadow': { level: 0.78, parts: [{ clip: 'shade-1.wav', gain: 1, rate: 0.8 }] },
  'hit:shadow': { level: 0.95, parts: [{ clip: 'shade-2.wav', gain: 1, rate: 0.8 }, { clip: 'slam-2.ogg', gain: 0.6, rate: 0.8 }] },
  'area:shadow': { level: 1.6, parts: [
    { clip: 'shade-3.wav', gain: 1, rate: 0.7, pan: -0.5 }, { clip: 'shade-4.wav', gain: 0.9, at: 0.12, rate: 0.62, pan: 0.5 }, { clip: 'shade-5.wav', gain: 0.6, at: 0.3, rate: 0.55 }, body(0.6),
  ] },
  'launch:arcane': { level: 0.55, parts: [{ clip: 'magic-snap.wav', gain: 1, rate: 1.2 }] },
  'hit:arcane': { level: 0.8, parts: [{ clip: 'magic-snap.wav', gain: 1 }, { clip: 'slam-1.ogg', gain: 0.4 }] },
  'swing:blade': { level: 0.18, parts: [{ clip: 'sword-swing.ogg', gain: 1 }] },
  'swing:point': { level: 0.18, parts: [{ clip: 'sword-swing.ogg', gain: 1, rate: 1.2 }] },
  'hit:blade': { level: 0.57, parts: [{ clip: 'sword-clash.wav', gain: 0.8 }, { clip: 'thud.ogg', gain: 0.7 }] },
  'hit:point': { level: 0.57, parts: [{ clip: 'sword-clash.wav', gain: 0.6, rate: 1.15 }, { clip: 'thud.ogg', gain: 0.8 }] },
  'hit:club': { level: 0.75, parts: [{ clip: 'slam-1.ogg', gain: 1, rate: 0.85 }, { clip: 'chainmail.wav', gain: 0.5, at: 0.02 }, { clip: 'clank.ogg', gain: 0.4 }] },
  'launch:arrow': { level: 0.44, parts: [{ clip: { moment: 'launch', element: 'steel', weapon: 'arrow' }, gain: 0.8 }, { clip: 'feathers.wav', gain: 0.7 }] },
  'heal': { level: 0.43, parts: [{ clip: 'gem.ogg', gain: 0.8, rate: 0.8 }, { clip: 'charm-1.ogg', gain: 0.7 }] },
  'teleport': { level: 0.29, parts: [{ clip: 'charm-2.ogg', gain: 1 }] },
};

/** The recorded version of a cue, if there is one. A critical hit and what flies to an area get an extra layer. */
export function recordingOf({ moment, element, weapon, strong, sound }: FxCue): Recording | undefined {
  const found = sound ? soundSource(sound.source) : RECORDINGS[moment === 'heal' || moment === 'teleport' ? moment : `${moment}:${weapon ?? element}`];
  // Plain steel has no weapon to sound like.
  if (!found || !strong) return found;
  return { ...found, parts: [...found.parts, { clip: { moment: moment === 'hit' ? 'crush' : 'approach', element }, gain: 0.8 }] };
}

const WEAPONS = ['blade', 'point', 'club', 'arrow'] as const;

/** The names of the finished sounds a design can use, grouped by moment. */
export const mixNames = (moment: 'swing' | 'launch' | 'hit' | 'area'): string[] => [
  ...(moment === 'area' ? [] : WEAPONS.map((weapon) => `${moment}:${weapon}`)), ...(moment === 'swing' ? [] : EFFECT_MATTERS.map((matter) => `${moment}:${matter}`)),
];

/** The sound behind the `source` of a design, or nothing if this version of the app does not have it. */
export function soundSource(source: string): Recording | undefined {
  const [kind, moment = '', matter = ''] = source.split(':');
  // Until it arrives from the Host, the synthesized sound of the matter covers for it.
  if (kind === 'asset') return { level: 0.7, parts: [{ clip: source, gain: 1, cut: MAX_SOUND_SECONDS, fade: 0.2 }] };
  if (kind === 'file') return RECORDED_FILES.includes(moment) ? { level: 0.7, parts: [{ clip: moment, gain: 1 }] } : undefined;
  const found = RECORDINGS[matter ? `${moment}:${matter}` : moment];
  if (found) return found;
  const cue = SYNTHESIZED.find((each) => `${each.moment}:${each.weapon ?? each.element}` === `${moment}:${matter}`);
  return cue && { parts: [{ clip: cue, gain: 1 }] };
}
/** The finished sounds that have no recording. */
const SYNTHESIZED: readonly FxCue[] = [
  ...(['launch', 'hit', 'area'] as const).flatMap((moment) => EFFECT_MATTERS.map((element): FxCue => ({ moment, element }))),
  ...(['swing', 'launch', 'hit'] as const).flatMap((moment) => WEAPONS.map((weapon): FxCue => ({ moment, element: 'steel', weapon }))),
];

/** Every file the recordings use. */
export const RECORDED_FILES: readonly string[] = [...new Set(Object.values(RECORDINGS).flatMap(({ parts }) => parts.flatMap(({ clip }) => (typeof clip === 'string' ? [clip] : []))))];
