import type { NativeDiceMaterial } from './materials';
import type { PhysicsDie, PhysicsImpact } from './physics';
import type { NativeDiceAppearance } from './preview';
import { mediaBytes, type DiceMedia } from './media';

type Bank = DiceMedia['surface'] | 'coin' | 'plastic' | 'wood' | 'glass';
function paths(bank: Bank, dice: boolean): string[] {
  if (bank === 'glass') return Array.from({ length: 5 }, (_, i) => 'effects/audio/impact-sounds/impactGlass_light_00' + String(i) + '.ogg');
  if (bank === 'coin') return Array.from({ length: 6 }, (_, i) => 'audio/dicehit/coinhit' + String(i + 1) + '.wav');
  if (dice) return Array.from({ length: bank === 'plastic' ? 15 : 12 }, (_, i) =>
    'audio/dicehit/dicehit' + String(i + 1) + '_' + bank + '.wav');
  return Array.from({ length: bank === 'metal' ? 9 : 7 }, (_, i) =>
    'audio/' + bank + '/surface_' + bank + String(i + 1) + '.wav');
}

// Body resonance (Hz) and decay time (seconds). One short, dry strike per contact.
const tones: Record<NativeDiceMaterial, [number, number]> = {
  wood: [640, 0.012], plastic: [1150, 0.014], stone: [860, 0.009],
  metal: [1980, 0.031], glass: [2640, 0.037],
};

function synthesize(context: AudioContext, material: NativeDiceMaterial, surface: PhysicsImpact['surface']): AudioBuffer {
  const [frequency, decay] = tones[material];
  const base = surface === 'floor' ? 180 : surface === 'wall' ? 350 : frequency * 0.81;
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * Math.max(0.09, 6 * decay)), context.sampleRate);
  const samples = buffer.getChannelData(0);
  let noise = 17;
  for (let i = 0; i < samples.length; i++) {
    const t = i / context.sampleRate;
    const phase = 2 * Math.PI * t;
    noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
    const attack = (noise / 2147483648 - 1) * Math.exp(-t / 0.002);
    const body = (Math.sin(phase * frequency) + 0.42 * Math.sin(phase * frequency * 2.37)) * Math.exp(-t / decay);
    const contact = Math.sin(phase * base) * Math.exp(-t / 0.015);
    samples[i] = Math.min(1, t * 4000) * (0.35 * attack + 0.25 * body + 0.29 * contact);
  }
  return buffer;
}

/** Only play fresh contacts. A suspended or unavailable output never queues audio or delays a roll. */
export function createContactAudio() {
  let context: AudioContext | undefined;
  const buffers = new Map<string, AudioBuffer>();
  const voices = new Set<AudioBufferSourceNode>();
  const banks = new Map<string, AudioBuffer[]>();
  const cursors = new Map<string, number>();
  const coins = new Set<string>();
  let floor: DiceMedia['surface'] = 'felt';
  let sound: DiceMedia['sound'] = 'none';

  function load(key: string, files: string[]) {
    const output = context;
    if (!output || banks.has(key)) return;
    const samples: AudioBuffer[] = [];
    banks.set(key, samples);
    // Decode in small groups. Never start a sound from a load callback.
    async function decode() {
      for (const file of files) {
        if (!output || output !== context) return;
        try {
          const bytes = await mediaBytes(file);
          if (output !== context) return;
          const sample = await output.decodeAudioData(bytes);
          if (output === context) samples.push(sample);
        } catch { /* Individual missing variants leave the other samples usable. */ }
      }
    }
    void decode();
  }

  function variation(key: string) {
    const samples = banks.get(key);
    if (!samples?.length) return undefined;
    const index = (cursors.get(key) ?? 0) % samples.length;
    cursors.set(key, index + 1);
    return samples[index];
  }

  function stop() {
    for (const voice of voices) {
      try { voice.stop(); } catch { /* Already stopped. */ }
    }
    voices.clear();
  }

  function dispose() {
    stop();
    buffers.clear();
    banks.clear();
    cursors.clear();
    coins.clear();
    const previous = context;
    context = undefined;
    if (previous) void previous.close().catch(() => {});
  }

  function prepare(media: DiceMedia, dice?: readonly PhysicsDie[], appearances?: Readonly<Record<string, NativeDiceAppearance>>) {
    try {
      context ??= new AudioContext({ latencyHint: 'interactive' });
      if (context.state === 'suspended') void context.resume().catch(() => {});
      floor = media.surface;
      sound = media.sound;
      load(floor, paths(floor, false));
      if (floor !== 'metal') load('wood_tray', paths('wood_tray', false));
      if (sound !== 'none') load('effect:' + sound, ['effects/audio/dsn/' + sound + '.mp3']);
      if (!dice) return;
      coins.clear();
      for (const die of dice) {
        if (die.kind === 'd2') coins.add(die.id);
        const bank = die.kind === 'd2' ? 'coin' : appearances?.[die.id]?.material ?? 'plastic';
        if (bank !== 'stone') load('die:' + bank, paths(bank, true));
      }
    } catch { /* No audio device. Continue visually. */ }
  }

  function celebrate(volume: number) {
    if (!context || context.state !== 'running' || !volume || sound === 'none') return;
    const sample = variation('effect:' + sound);
    if (!sample) return;
    try {
      const voice = context.createBufferSource();
      const gain = context.createGain();
      voice.buffer = sample;
      gain.gain.value = 0.32 * volume / 100;
      voice.connect(gain).connect(context.destination);
      voice.onended = () => { voices.delete(voice); };
      voice.start();
      voices.add(voice);
    } catch { /* A celebration is optional. */ }
  }

  function play(impacts: readonly PhysicsImpact[], appearances: Readonly<Record<string, NativeDiceAppearance>>,
    volume: number, speed: number) {
    if (!context || context.state !== 'running' || !volume || !impacts.length) return;
    // Ignore tiny solver chatter. Prefer the loudest contacts in a crowded frame.
    const hits = impacts.filter(hit => hit.impulse >= 0.55)
      .sort((a, b) => b.impulse - a.impulse).slice(0, Math.max(0, Math.min(4, 8 - voices.size)))
      .sort((a, b) => a.time - b.time);
    const first = hits[0];
    if (!first) return;
    const now = context.currentTime;
    try {
      for (const hit of hits) {
        const material = appearances[hit.dieId]?.material ?? 'plastic';
        const key = material + ':' + hit.surface;
        const bank = coins.has(hit.dieId) ? 'die:coin' : hit.surface === 'die' ? 'die:' + material
          : hit.surface === 'wall' && floor !== 'metal' ? 'wood_tray' : floor;
        const sample = variation(bank);
        let buffer = sample ?? buffers.get(key);
        if (!buffer) {
          buffer = synthesize(context, material, hit.surface);
          buffers.set(key, buffer);
        }
        const voice = context.createBufferSource();
        voice.buffer = buffer;
        voice.playbackRate.value = 0.94 + 0.12 * Math.min(1, hit.impulse / 8);
        const gain = context.createGain();
        gain.gain.value = (sample ? 0.23 : 0.125) * (volume / 100) * Math.min(1, hit.impulse / 5);
        const pan = context.createStereoPanner();
        pan.pan.value = hit.pan * 0.75;
        voice.connect(gain).connect(pan).connect(context.destination);
        voice.onended = () => { voices.delete(voice); };
        voice.start(now + Math.min(0.035, (hit.time - first.time) / speed));
        voices.add(voice);
      }
    } catch { stop(); }
  }
  return { prepare, play, celebrate, stop, dispose };
}
