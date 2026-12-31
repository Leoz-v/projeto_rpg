import type { VoiceCommand, VoiceRoster, VoiceSignal } from '../../shared/protocol';

export type VoiceEvent = { kind: 'roster'; roster: VoiceRoster } | { kind: 'signal'; signal: VoiceSignal };

interface VoiceRoomOptions {
  isGm: (playerId: string) => boolean;
  /** Todos os conectados à mesa, mestre incluído. */
  audience: () => Iterable<string>;
  send: (playerId: string, event: VoiceEvent) => void;
  newId: () => string;
  now?: () => number;
}

const RATE_WINDOW_MS = 10_000;
/** Uma entrada com a mesa cheia troca algumas dezenas de sinais por pessoa. */
const MAX_COMMANDS_PER_WINDOW = 600;

/**
 * A sala de voz da mesa (nota 0398): quem está nela, quem o mestre silenciou e
 * a conversa reservada. O som não passa por aqui, só o que os participantes
 * precisam para se conectar. Dura enquanto a mesa está aberta.
 */
export class VoiceRoom {
  private readonly members = new Map<string, { session: string; muted: boolean }>();
  /** Continua valendo se a pessoa sair e voltar. */
  private readonly silenced = new Set<string>();
  /** O mestre e os escolhidos por ele; vazio sem conversa reservada. */
  private readonly reserved = new Set<string>();
  private readonly rate = new Map<string, { start: number; count: number }>();

  constructor(private readonly options: VoiceRoomOptions) {}

  command(playerId: string, command: VoiceCommand): void {
    if (!this.allow(playerId)) return;
    switch (command.action) {
      case 'join':
        this.members.set(playerId, { session: this.options.newId(), muted: command.muted });
        break;
      case 'leave':
        if (!this.remove(playerId)) return;
        break;
      case 'mute': {
        const member = this.members.get(playerId);
        if (!member || member.muted === command.muted) return;
        member.muted = command.muted;
        break;
      }
      case 'signal': {
        const from = this.members.get(playerId);
        const to = this.members.get(command.to);
        if (!from || to?.session !== command.session || command.to === playerId) return;
        this.options.send(command.to, { kind: 'signal', signal: { from: playerId, session: from.session, data: command.data } });
        return;
      }
      case 'silence':
        if (!this.options.isGm(playerId) || this.options.isGm(command.playerId)) return;
        if (command.silenced) this.silenced.add(command.playerId);
        else this.silenced.delete(command.playerId);
        break;
      case 'private': {
        if (!this.options.isGm(playerId) || !this.members.has(playerId)) return;
        this.reserved.clear();
        const chosen = command.playerIds.filter((id) => id !== playerId && this.members.has(id));
        if (chosen.length > 0) for (const id of [playerId, ...chosen]) this.reserved.add(id);
        break;
      }
    }
    this.announce();
  }

  /** A conexão com a mesa caiu. */
  disconnected(playerId: string): void {
    this.rate.delete(playerId);
    if (this.remove(playerId)) this.announce();
  }

  rosterFor(playerId: string): VoiceRoster {
    const inside = this.reserved.has(playerId);
    return {
      members: [...this.members].map(([id, member]) => ({
        playerId: id, session: member.session, muted: member.muted, silenced: this.silenced.has(id),
        // Dentro e fora da conversa reservada não se ouvem, nos dois sentidos.
        audible: this.members.has(playerId) && this.reserved.has(id) === inside,
      })),
      privateWith: inside ? [...this.reserved] : null,
    };
  }

  private remove(playerId: string): boolean {
    if (!this.members.delete(playerId)) return false;
    if (this.reserved.delete(playerId) && (this.options.isGm(playerId) || this.reserved.size < 2)) this.reserved.clear();
    return true;
  }

  private announce(): void {
    for (const id of this.options.audience()) this.options.send(id, { kind: 'roster', roster: this.rosterFor(id) });
  }

  private allow(playerId: string): boolean {
    const now = (this.options.now ?? Date.now)();
    const window = this.rate.get(playerId);
    if (!window || now - window.start >= RATE_WINDOW_MS) {
      this.rate.set(playerId, { start: now, count: 1 });
      return true;
    }
    window.count += 1;
    return window.count <= MAX_COMMANDS_PER_WINDOW;
  }
}
