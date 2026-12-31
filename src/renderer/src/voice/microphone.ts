import type { GateMode } from './voice-gate';
import type { GateReport, GateSettings } from './voice-gate.worklet';
import gateUrl from './voice-gate.worklet?worker&url';

/** O microfone depois do filtro: uma trilha só, enviada a todos. */
export interface Microphone {
  track: MediaStreamTrack;
  setGate: (mode: GateMode, threshold: number) => void;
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
  const context = new AudioContext();
  const release = (): void => {
    for (const track of raw.getTracks()) track.stop();
    void context.close().catch(() => undefined);
  };
  try {
    await context.audioWorklet.addModule(gateUrl);
    await context.resume();
    const gate = new AudioWorkletNode(context, 'voice-gate', { channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1] });
    gate.port.onmessage = (event: MessageEvent<GateReport>) => { onReport(event.data); };
    const destination = context.createMediaStreamDestination();
    context.createMediaStreamSource(raw).connect(gate).connect(destination);
    const track = destination.stream.getAudioTracks()[0];
    if (!track) throw new Error('Sem trilha de áudio');
    raw.getAudioTracks()[0]?.addEventListener('ended', onEnded);
    return {
      track,
      setGate: (mode, threshold) => { gate.port.postMessage({ mode, threshold } satisfies GateSettings); },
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
