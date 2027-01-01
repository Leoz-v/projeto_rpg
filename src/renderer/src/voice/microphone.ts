import type { GateMode } from './voice-gate';
import type { GateReport, GateSettings } from './voice-gate.worklet';
import gateUrl from './voice-gate.worklet?worker&url';
import { RELAY_RATE } from './voice-playout';

/** O microfone depois do filtro: uma trilha só, enviada a todos. */
export interface Microphone {
  track: MediaStreamTrack;
  setGate: (mode: GateMode, threshold: number) => void;
  /** Entrega também o som em pacotes, para ir pela mesa; `null` para de entregar. */
  relay: (listener: ((packet: Float32Array<ArrayBuffer>) => void) | null) => void;
  stop: () => void;
}

export async function openMicrophone(deviceId: string, onReport: (report: GateReport) => void, onEnded: () => void): Promise<Microphone> {
  const audio: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
  // Um aparelho desligado não impede a entrada: cai no padrão do sistema.
  const raw = await navigator.mediaDevices.getUserMedia({ audio: { ...audio, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } })
    .catch((err: unknown) => {
      if (deviceId && err instanceof DOMException && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError')) {
        return navigator.mediaDevices.getUserMedia({ audio });
      }
      throw err;
    });
  const context = new AudioContext({ sampleRate: RELAY_RATE });
  const release = (): void => {
    for (const track of raw.getTracks()) track.stop();
    void context.close().catch(() => undefined);
  };
  try {
    await context.audioWorklet.addModule(gateUrl);
    await context.resume();
    const gate = new AudioWorkletNode(context, 'voice-gate', { channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1] });
    const settings: GateSettings = { mode: 'closed', threshold: 1, relay: false };
    let onPacket: ((packet: Float32Array<ArrayBuffer>) => void) | null = null;
    gate.port.onmessage = ({ data }: MessageEvent<GateReport | Float32Array<ArrayBuffer>>) => {
      if (data instanceof Float32Array) onPacket?.(data);
      else onReport(data);
    };
    const destination = context.createMediaStreamDestination();
    context.createMediaStreamSource(raw).connect(gate).connect(destination);
    const track = destination.stream.getAudioTracks()[0];
    if (!track) throw new Error('Sem trilha de áudio');
    raw.getAudioTracks()[0]?.addEventListener('ended', onEnded);
    return {
      track,
      setGate: (mode, threshold) => { gate.port.postMessage(Object.assign(settings, { mode, threshold })); },
      relay: (listener) => {
        onPacket = listener;
        if (settings.relay !== (listener !== null)) gate.port.postMessage(Object.assign(settings, { relay: listener !== null }));
      },
      stop: () => {
        gate.port.onmessage = null;
        track.stop();
        release();
      },
    };
  } catch (err: unknown) {
    release();
    throw err;
  }
}
