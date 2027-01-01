import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { VoiceCommandSchema, type VoiceSignalData } from '../../shared/protocol';
import { type VoiceEvent, VoiceRoom } from './voice-room';

const [GM, ANA, BRUNO, CAIO] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()] as const;
const OFFER: VoiceSignalData = { kind: 'description', type: 'offer', sdp: 'v=0' };

function setup() {
  const sent: { to: string; event: VoiceEvent }[] = [];
  let now = 0;
  const room = new VoiceRoom({
    isGm: (id) => id === GM, audience: () => [GM, ANA, BRUNO, CAIO], newId: randomUUID, now: () => now,
    send: (to, event) => { sent.push({ to, event }); },
  });
  const member = (viewer: string, id: string) => room.rosterFor(viewer).members.find((m) => m.playerId === id);
  const hears = (viewer: string, id: string) => member(viewer, id)?.audible;
  const signals = () => sent.filter((s) => s.event.kind === 'signal');
  return { room, sent, member, hears, signals, advance: (ms: number) => { now += ms; } };
}

describe('VoiceRoom', () => {
  it('announces who joined, muted and left to the whole table', () => {
    const { room, sent, member } = setup();
    room.command(ANA, { action: 'join', muted: false });
    expect(sent.map((s) => s.to)).toEqual([GM, ANA, BRUNO, CAIO]);
    room.command(ANA, { action: 'mute', muted: true });
    expect(member(BRUNO, ANA)).toMatchObject({ muted: true, silenced: false, audible: false });
    room.command(BRUNO, { action: 'join', muted: false });
    expect(member(BRUNO, ANA)?.audible).toBe(true);
    room.disconnected(ANA);
    expect(member(BRUNO, ANA)).toBeUndefined();
  });

  it('relays signals only between current members', () => {
    const { room, member, signals } = setup();
    room.command(ANA, { action: 'join', muted: false });
    room.command(BRUNO, { action: 'join', muted: false });
    const old = member(ANA, BRUNO)?.session ?? '';
    room.command(ANA, { action: 'signal', to: BRUNO, session: old, data: OFFER });
    expect(signals()).toHaveLength(1);
    expect(signals()[0]).toMatchObject({ to: BRUNO, event: { signal: { from: ANA, session: member(BRUNO, ANA)?.session, data: OFFER } } });
    // Quem voltou tem outra entrada: um sinal atrasado para a antiga não chega.
    room.command(BRUNO, { action: 'join', muted: false });
    room.command(ANA, { action: 'signal', to: BRUNO, session: old, data: OFFER });
    room.command(CAIO, { action: 'signal', to: BRUNO, session: member(ANA, BRUNO)?.session ?? '', data: OFFER });
    expect(signals()).toHaveLength(1);
  });

  it('lets only the GM silence, and keeps it when the player comes back', () => {
    const { room, member } = setup();
    for (const id of [GM, ANA, BRUNO]) room.command(id, { action: 'join', muted: false });
    room.command(BRUNO, { action: 'silence', playerId: ANA, silenced: true });
    room.command(GM, { action: 'silence', playerId: GM, silenced: true });
    expect(member(BRUNO, ANA)?.silenced).toBe(false);
    expect(member(BRUNO, GM)?.silenced).toBe(false);
    room.command(GM, { action: 'silence', playerId: ANA, silenced: true });
    room.command(ANA, { action: 'leave' });
    room.command(ANA, { action: 'join', muted: false });
    expect(member(BRUNO, ANA)?.silenced).toBe(true);
    room.command(GM, { action: 'silence', playerId: ANA, silenced: false });
    expect(member(BRUNO, ANA)?.silenced).toBe(false);
  });

  it('isolates a private conversation both ways, and tells only its members', () => {
    const { room, hears } = setup();
    for (const id of [GM, ANA, BRUNO, CAIO]) room.command(id, { action: 'join', muted: false });
    room.command(ANA, { action: 'private', playerIds: [BRUNO] });
    expect(hears(CAIO, ANA)).toBe(true);
    room.command(GM, { action: 'private', playerIds: [ANA] });
    expect([hears(GM, ANA), hears(ANA, GM), hears(BRUNO, CAIO)]).toEqual([true, true, true]);
    expect([hears(BRUNO, GM), hears(BRUNO, ANA), hears(ANA, BRUNO), hears(GM, CAIO)]).toEqual([false, false, false, false]);
    expect(room.rosterFor(ANA).privateWith).toEqual([GM, ANA]);
    expect(room.rosterFor(BRUNO).privateWith).toBeNull();
    room.command(GM, { action: 'private', playerIds: [] });
    expect(hears(BRUNO, GM)).toBe(true);
  });

  it('ends the private conversation when the GM or the last player leaves', () => {
    for (const leaver of [GM, ANA]) {
      const { room } = setup();
      for (const id of [GM, ANA, BRUNO]) room.command(id, { action: 'join', muted: false });
      room.command(GM, { action: 'private', playerIds: [ANA] });
      room.disconnected(leaver);
      expect(room.rosterFor(leaver === GM ? ANA : GM).privateWith).toBeNull();
    }
  });

  it('ignores a flood until the next window', () => {
    const { room, sent, advance } = setup();
    for (let i = 0; i < 2000; i++) room.command(ANA, { action: 'join', muted: false });
    expect(sent.length).toBe(600 * 4);
    advance(10_000);
    room.command(ANA, { action: 'leave' });
    expect(sent.length).toBe(601 * 4);
  });

  it('relays sound only to who may hear the speaker', () => {
    const { room, sent } = setup();
    const heard = (from: string, to: string[]) => {
      sent.length = 0;
      room.command(from, { action: 'audio', to, data: 'AAAA' });
      return sent.map((s) => s.to);
    };
    for (const id of [GM, ANA, BRUNO]) room.command(id, { action: 'join', muted: false });
    // Repetidos, quem fala e quem está fora da voz não contam.
    expect(heard(ANA, [GM, GM, BRUNO, ANA, CAIO])).toEqual([GM, BRUNO]);
    expect(sent[0]?.event).toEqual({ kind: 'audio', audio: { from: ANA, data: 'AAAA' } });
    expect(heard(CAIO, [GM])).toEqual([]);
    room.command(GM, { action: 'private', playerIds: [ANA] });
    expect(heard(ANA, [GM, BRUNO])).toEqual([GM]);
    expect(heard(BRUNO, [GM, ANA])).toEqual([]);
    room.command(GM, { action: 'silence', playerId: ANA, silenced: true });
    expect(heard(ANA, [GM])).toEqual([]);
  });

  it('limits sound apart from the commands', () => {
    const { room, sent, member } = setup();
    for (const id of [ANA, BRUNO]) room.command(id, { action: 'join', muted: false });
    sent.length = 0;
    for (let i = 0; i < 1000; i++) room.command(ANA, { action: 'audio', to: [BRUNO], data: 'AAAA' });
    expect(sent).toHaveLength(400);
    room.command(ANA, { action: 'mute', muted: true });
    expect(member(BRUNO, ANA)?.muted).toBe(true);
  });

  it('bounds what a signal may carry', () => {
    const signal = (data: object) => VoiceCommandSchema.safeParse({ action: 'signal', to: ANA, session: BRUNO, data }).success;
    expect(signal(OFFER)).toBe(true);
    expect(signal({ ...OFFER, sdp: 'x'.repeat(20_001) })).toBe(false);
    expect(VoiceCommandSchema.safeParse({ action: 'audio', to: [ANA], data: 'A'.repeat(2_004) }).success).toBe(false);
    expect(VoiceCommandSchema.safeParse({ action: 'audio', to: [ANA], data: 'não é base64' }).success).toBe(false);
    expect(signal({ kind: 'candidate', candidate: 'x'.repeat(1_001), sdpMid: null, sdpMLineIndex: null })).toBe(false);
  });
});
