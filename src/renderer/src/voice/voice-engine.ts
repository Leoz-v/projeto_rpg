import type { VoiceCommand, VoiceMember, VoiceRoster, VoiceSignal } from '../../../shared/protocol';
import { type Microphone, openMicrophone } from './microphone';
import { type GateMode, meterOf, thresholdOf } from './voice-gate';
import { type LinkStatus, VoiceLink } from './voice-link';
import { getVoiceSettings, onVoiceSettings } from './voice-settings';

export interface VoiceSnapshot {
  status: 'out' | 'joining' | 'in';
  muted: boolean;
  roster: VoiceRoster;
  /** Quem está falando agora, incluindo você. */
  speaking: ReadonlySet<string>;
  links: Readonly<Record<string, LinkStatus>>;
  /** Volume do microfone, de 0 a 1. */
  level: number;
  /** Entrou sem microfone: ouve, mas não fala. */
  listening: boolean;
  error: string | null;
}

const EMPTY: VoiceSnapshot = {
  status: 'out', muted: false, roster: { members: [], privateWith: null }, speaking: new Set(), links: {}, level: 0, listening: false, error: null,
};
const SPEAKING_POLL_MS = 120;
/** Volume a partir do qual alguém conta como falando. */
const SPEAKING_LEVEL = 0.01;

export function microphoneError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError') return 'O sistema bloqueou o microfone. Libere-o nas configurações de privacidade. Por enquanto, você só ouve.';
  if (name === 'NotFoundError') return 'Nenhum microfone encontrado. Por enquanto, você só ouve.';
  if (name === 'NotReadableError') return 'Outro programa está usando o microfone. Por enquanto, você só ouve.';
  return 'Não foi possível abrir o microfone. Por enquanto, você só ouve.';
}

/** A tecla de falar não vale enquanto se escreve. */
function typing(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('input:not([type="range"], [type="checkbox"], [type="radio"], [type="button"]), textarea, select, [contenteditable]') !== null;
}

/** A voz desta janela: o microfone, uma conexão por pessoa e o que a lista do Host manda. */
export class VoiceEngine {
  private snapshot = EMPTY;
  private readonly listeners = new Set<() => void>();
  private readonly links = new Map<string, { session: string; link: VoiceLink }>();
  private microphone: Microphone | null = null;
  private micLevel = 0;
  private micOpen = false;
  private held = false;
  private attempt = 0;
  private poll: ReturnType<typeof setInterval> | undefined;
  private readonly abort = new AbortController();
  private readonly stopSettings: () => void;
  private device = getVoiceSettings().input;

  constructor(private readonly playerId: string, private readonly send: (command: VoiceCommand) => void) {
    const { signal } = this.abort;
    window.addEventListener('keydown', (e) => {
      const { mode, key } = getVoiceSettings();
      if (mode === 'push' && e.code === key && !e.repeat && !typing(e.target)) this.hold(true);
    }, { signal });
    window.addEventListener('keyup', (e) => { if (e.code === getVoiceSettings().key) this.hold(false); }, { signal });
    // Trocar de janela com a tecla apertada não deixa o microfone aberto.
    window.addEventListener('blur', () => { this.hold(false); }, { signal });
    this.stopSettings = onVoiceSettings(() => { this.applySettings(); });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  readonly getSnapshot = (): VoiceSnapshot => this.snapshot;

  async join(): Promise<void> {
    if (this.snapshot.status !== 'out') return;
    this.update({ status: 'joining', error: null, listening: false });
    await this.openMic();
    // `leave` durante o pedido de permissão.
    if (this.current().status !== 'joining') {
      this.closeMic();
      return;
    }
    this.send({ action: 'join', muted: this.snapshot.muted });
    this.poll = setInterval(() => { this.watchSpeaking(); }, SPEAKING_POLL_MS);
  }

  leave(): void {
    if (this.snapshot.status === 'out') return;
    this.send({ action: 'leave' });
    this.shutdown();
  }

  setMuted(muted: boolean): void {
    this.update({ muted });
    this.applyGate();
    if (this.snapshot.status === 'in') this.send({ action: 'mute', muted });
  }

  /** A lista do Host decide com quem conectar, a quem mandar som e quem tocar. */
  onRoster(roster: VoiceRoster): void {
    const self = roster.members.find((member) => member.playerId === this.playerId);
    if (this.snapshot.status === 'out') {
      // Sobrou de antes de recarregar a janela.
      if (self) this.send({ action: 'leave' });
      this.update({ roster });
      return;
    }
    if (!self && this.snapshot.status === 'in') {
      this.shutdown();
      this.update({ roster });
      return;
    }
    this.update({ roster, ...(self ? { status: 'in' as const } : {}) });
    if (!self) return;
    const others = roster.members.filter((member) => member.playerId !== this.playerId);
    for (const [id, { session, link }] of this.links) {
      if (others.some((member) => member.playerId === id && member.session === session)) continue;
      link.close();
      this.links.delete(id);
    }
    for (const member of others) if (!this.links.has(member.playerId)) this.connect(member);
    this.applyRoster();
    this.applyGate();
  }

  onSignal({ from, session, data }: VoiceSignal): void {
    const entry = this.links.get(from);
    if (entry?.session === session) entry.link.receive(data);
  }

  destroy(): void {
    this.leave();
    this.abort.abort();
    this.stopSettings();
    this.listeners.clear();
  }

  private connect(member: VoiceMember): void {
    const { playerId, session } = member;
    const link = new VoiceLink({
      caller: this.playerId < playerId,
      send: (data) => { this.send({ action: 'signal', to: playerId, session, data }); },
      onStatus: () => { this.publishLinks(); },
    });
    link.setOutput(getVoiceSettings().output);
    this.links.set(playerId, { session, link });
  }

  private applyRoster(): void {
    const { members } = this.snapshot.roster;
    const silenced = members.find((member) => member.playerId === this.playerId)?.silenced ?? false;
    for (const member of members) {
      const link = this.links.get(member.playerId)?.link;
      if (!link) continue;
      link.setTrack(member.audible && !silenced ? (this.microphone?.track ?? null) : null);
      link.setPlayback(!member.audible || member.silenced, getVoiceSettings().volumes[member.playerId] ?? 100);
    }
    this.publishLinks();
  }

  private applyGate(): void {
    const { mode, sensitivity } = getVoiceSettings();
    const gate: GateMode = this.snapshot.muted ? 'closed' : mode === 'detect' ? 'voice' : this.held ? 'open' : 'closed';
    this.microphone?.setGate(gate, thresholdOf(sensitivity));
  }

  private applySettings(): void {
    const { input, output } = getVoiceSettings();
    for (const { link } of this.links.values()) link.setOutput(output);
    this.applyRoster();
    this.applyGate();
    if (input === this.device) return;
    this.device = input;
    if (this.snapshot.status !== 'out') void this.openMic();
  }

  private hold(held: boolean): void {
    if (held === this.held) return;
    this.held = held;
    this.applyGate();
  }

  private async openMic(): Promise<void> {
    const attempt = ++this.attempt;
    this.closeMic();
    try {
      const microphone = await openMicrophone(getVoiceSettings().input, ({ level, open }) => {
        this.micLevel = level;
        this.micOpen = open;
      }, () => { this.micLost(attempt); });
      // Trocou de aparelho ou saiu enquanto este abria.
      if (attempt !== this.attempt || this.snapshot.status === 'out') {
        microphone.stop();
        return;
      }
      this.microphone = microphone;
      this.update({ error: null, listening: false });
    } catch (err: unknown) {
      if (attempt !== this.attempt) return;
      this.update({ error: microphoneError(err), listening: true });
    }
    this.applyGate();
    this.applyRoster();
  }

  private micLost(attempt: number): void {
    if (attempt !== this.attempt) return;
    this.closeMic();
    this.update({ error: 'O microfone foi desconectado. Escolha outro em Opções → VTT → Voz.', listening: true });
    this.applyRoster();
  }

  private closeMic(): void {
    this.microphone?.stop();
    this.microphone = null;
    this.micLevel = 0;
    this.micOpen = false;
  }

  private shutdown(): void {
    this.attempt++;
    clearInterval(this.poll);
    for (const { link } of this.links.values()) link.close();
    this.links.clear();
    this.closeMic();
    this.held = false;
    this.update({ status: 'out', speaking: new Set(), links: {}, level: 0, listening: false, error: null });
  }

  private watchSpeaking(): void {
    const speaking = new Set<string>();
    for (const [id, { link }] of this.links) if (link.level >= SPEAKING_LEVEL) speaking.add(id);
    const silenced = this.snapshot.roster.members.find((member) => member.playerId === this.playerId)?.silenced;
    if (this.micOpen && !silenced && this.micLevel >= SPEAKING_LEVEL / 4) speaking.add(this.playerId);
    const level = Math.round(meterOf(this.micLevel) * 20) / 20;
    const same = speaking.size === this.snapshot.speaking.size && [...speaking].every((id) => this.snapshot.speaking.has(id));
    if (!same || level !== this.snapshot.level) this.update({ level, ...(same ? {} : { speaking }) });
  }

  private publishLinks(): void {
    this.update({ links: Object.fromEntries([...this.links].map(([id, { link }]) => [id, link.status])) });
  }

  /** Lido de novo depois de um `await`: outra ação pode ter mudado o estado. */
  private current(): VoiceSnapshot {
    return this.snapshot;
  }

  private update(patch: Partial<VoiceSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }
}
