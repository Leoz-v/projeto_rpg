import { useEffect, useSyncExternalStore } from 'react';
import type { VoiceCommand } from '../../../shared/protocol';
import { onVoiceEvent } from '../store/table';
import { VoiceEngine, type VoiceSnapshot } from './voice-engine';

/** A voz da mesa aberta, compartilhada pelo cabeçalho e pelos painéis. */
let engine: VoiceEngine | null = null;
const listeners = new Set<() => void>();
const notify = (): void => { for (const listener of listeners) listener(); };

const send = (command: VoiceCommand): void => {
  void window.vtt.voiceCommand(command).then((result) => {
    // A mesa pode ter fechado no meio.
    if (!result.ok) console.warn('Voz:', result.error.message);
  });
};

function start(playerId: string): () => void {
  const current = new VoiceEngine(playerId, send);
  engine = current;
  current.subscribe(notify);
  let heard = false;
  const stop = onVoiceEvent((event) => {
    if (event.kind === 'signal') current.onSignal(event.signal);
    else if (event.kind === 'audio') current.onAudio(event.audio);
    else {
      heard = true;
      current.onRoster(event.roster);
    }
  });
  // A lista de antes de a tela abrir; uma mais nova que chegou no meio vale mais.
  void window.vtt.voiceRoster().then((result) => {
    if (result.ok && !heard && engine === current) current.onRoster(result.value);
  });
  notify();
  return () => {
    stop();
    current.destroy();
    if (engine === current) engine = null;
    notify();
  };
}

export function useVoiceSession(playerId: string): void {
  useEffect(() => start(playerId), [playerId]);
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const useVoice = (): VoiceSnapshot | null => useSyncExternalStore(subscribe, () => engine?.getSnapshot() ?? null);

export const voice = {
  join: (): void => { void engine?.join(); },
  leave: (): void => { engine?.leave(); },
  setMuted: (muted: boolean): void => { engine?.setMuted(muted); },
  silence: (playerId: string, silenced: boolean): void => { send({ action: 'silence', playerId, silenced }); },
  talkPrivately: (playerIds: string[]): void => { send({ action: 'private', playerIds }); },
};
