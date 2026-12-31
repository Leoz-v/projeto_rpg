import type { VoiceSignalData } from '../../../shared/protocol';

/** `relayed`: sem caminho direto, o som passa pela mesa (nota 0400). */
export type LinkStatus = 'connecting' | 'connected' | 'relayed';

/** Tempo para uma queda passageira se resolver antes de refazer o caminho. */
const RETRY_MS = 4_000;
/** Sem caminho entre os dois, as tentativas ficam cada vez mais raras. */
const MAX_RETRY_MS = 60_000;
/** Prazo para o caminho direto antes de mostrar que o som vai pela mesa. */
const DIRECT_MS = 4_000;

/**
 * A conexão de voz com uma pessoa (nota 0398). Só um dos dois lados chama
 * (`caller`), então as ofertas nunca se cruzam. Sem servidores de fora: os
 * caminhos são os endereços dos dois na rede local ou virtual.
 */
export class VoiceLink {
  status: LinkStatus = 'connecting';
  private readonly pc = new RTCPeerConnection({ iceServers: [] });
  private readonly audio = new Audio();
  private sender: RTCRtpSender | undefined;
  private track: MediaStreamTrack | null = null;
  private work: Promise<void> = Promise.resolve();
  private readonly early: RTCIceCandidateInit[] = [];
  private retry: ReturnType<typeof setTimeout> | undefined;
  private retryMs = RETRY_MS;
  private deadline: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  constructor(private readonly options: {
    caller: boolean;
    send: (data: VoiceSignalData) => void;
    onStatus: () => void;
  }) {
    this.audio.autoplay = true;
    this.pc.onicecandidate = ({ candidate }) => {
      if (candidate) options.send({ kind: 'candidate', candidate: candidate.candidate, sdpMid: candidate.sdpMid, sdpMLineIndex: candidate.sdpMLineIndex });
    };
    this.pc.ontrack = ({ track }) => {
      this.audio.srcObject = new MediaStream([track]);
      void this.audio.play().catch(() => undefined);
    };
    this.pc.onconnectionstatechange = () => { this.changed(); };
    this.waitDirect();
    if (options.caller) {
      this.sender = this.pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      this.offer(false);
    }
  }

  receive(data: VoiceSignalData): void {
    this.run(async () => {
      if (data.kind === 'candidate') {
        const { candidate, sdpMid, sdpMLineIndex } = data;
        if (this.pc.remoteDescription) await this.pc.addIceCandidate({ candidate, sdpMid, sdpMLineIndex });
        else this.early.push({ candidate, sdpMid, sdpMLineIndex });
        return;
      }
      // Cada lado só aceita o papel do outro.
      if ((data.type === 'offer') === this.options.caller) return;
      await this.pc.setRemoteDescription({ type: data.type, sdp: data.sdp });
      for (const candidate of this.early.splice(0)) await this.pc.addIceCandidate(candidate);
      if (data.type === 'answer') return;
      const [transceiver] = this.pc.getTransceivers();
      if (transceiver) {
        transceiver.direction = 'sendrecv';
        this.sender = transceiver.sender;
        await this.sender.replaceTrack(this.track);
      }
      await this.describe(await this.pc.createAnswer());
    });
  }

  /** O que esta pessoa recebe de nós; `null` não manda som nenhum. */
  setTrack(track: MediaStreamTrack | null): void {
    if (track === this.track) return;
    this.track = track;
    this.run(async () => { await this.sender?.replaceTrack(this.track); });
  }

  setPlayback(muted: boolean, volume: number): void {
    this.audio.muted = muted;
    this.audio.volume = Math.min(1, Math.max(0, volume / 100));
  }

  setOutput(deviceId: string): void {
    // Aparelho desligado: continua no atual.
    void this.audio.setSinkId(deviceId).catch(() => undefined);
  }

  /** Volume do som que chega, de 0 a 1. */
  get level(): number {
    if (this.audio.muted) return 0;
    const receiver = this.pc.getReceivers()[0];
    return Math.max(0, ...(receiver?.getSynchronizationSources() ?? []).map((source) => source.audioLevel ?? 0));
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.retry);
    clearTimeout(this.deadline);
    this.pc.onicecandidate = null;
    this.pc.ontrack = null;
    this.pc.onconnectionstatechange = null;
    this.pc.close();
    this.audio.pause();
    this.audio.srcObject = null;
  }

  private offer(iceRestart: boolean): void {
    this.run(async () => {
      await this.sender?.replaceTrack(this.track);
      await this.describe(await this.pc.createOffer({ iceRestart }));
    });
  }

  private async describe(description: RTCSessionDescriptionInit): Promise<void> {
    await this.pc.setLocalDescription(description);
    if (this.closed || !description.sdp || (description.type !== 'offer' && description.type !== 'answer')) return;
    this.options.send({ kind: 'description', type: description.type, sdp: description.sdp });
  }

  private changed(): void {
    const { connectionState } = this.pc;
    clearTimeout(this.retry);
    if (connectionState === 'connected') {
      clearTimeout(this.deadline);
      this.status = 'connected';
      this.retryMs = RETRY_MS;
    } else if (this.status === 'connected') {
      this.status = 'connecting';
      this.waitDirect();
    }
    if (this.options.caller && (connectionState === 'failed' || connectionState === 'disconnected')) {
      this.retry = setTimeout(() => { this.offer(true); }, this.retryMs);
      this.retryMs = Math.min(MAX_RETRY_MS, this.retryMs * 2);
    }
    this.options.onStatus();
  }

  private waitDirect(): void {
    this.deadline = setTimeout(() => {
      this.status = 'relayed';
      this.options.onStatus();
    }, DIRECT_MS);
  }

  /** Uma negociação por vez. Um sinal inválido não derruba as outras conexões. */
  private run(task: () => Promise<void>): void {
    this.work = this.work.then(async () => { if (!this.closed) await task(); }).catch((err: unknown) => {
      if (!this.closed) console.warn('Voz: falha ao negociar a conexão', err);
    });
  }
}
