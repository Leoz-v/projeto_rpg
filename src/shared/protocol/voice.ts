import { z } from 'zod';
import { UuidSchema } from './common';

/**
 * Chat de voz (nota 0398): o som vai direto entre os computadores (WebRTC); o
 * Host apresenta os participantes e diz quem pode ouvir quem. Onde o caminho
 * direto não abre, o som passa pela mesa (nota 0400). Nada disto entra no estado
 * da sessão nem na campanha salva.
 */

/** Um pacote Opus de 40 ms, em base64: cerca de 160 caracteres na taxa que o app usa. */
export const VoicePacketSchema = z.base64().min(4).max(2_000);

/** O que dois participantes trocam para abrir a conexão entre eles. */
export const VoiceSignalDataSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('description'), type: z.enum(['offer', 'answer']), sdp: z.string().min(1).max(20_000) }),
  z.strictObject({
    kind: z.literal('candidate'),
    candidate: z.string().max(1_000),
    sdpMid: z.string().max(64).nullable(),
    sdpMLineIndex: z.int().min(0).max(64).nullable(),
  }),
]);
export type VoiceSignalData = z.infer<typeof VoiceSignalDataSchema>;

export const VoiceCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('join'), muted: z.boolean() }),
  z.strictObject({ action: z.literal('leave') }),
  z.strictObject({ action: z.literal('mute'), muted: z.boolean() }),
  /** `session` é a entrada de quem recebe: um sinal para uma entrada antiga é descartado. */
  z.strictObject({ action: z.literal('signal'), to: UuidSchema, session: UuidSchema, data: VoiceSignalDataSchema }),
  /** Som para quem não tem caminho direto até quem fala. */
  z.strictObject({ action: z.literal('audio'), to: z.array(UuidSchema).min(1).max(64), data: VoicePacketSchema }),
  /** Só o mestre: silencia alguém para a mesa toda. */
  z.strictObject({ action: z.literal('silence'), playerId: UuidSchema, silenced: z.boolean() }),
  /** Só o mestre: conversa reservada com estes jogadores; lista vazia a encerra. */
  z.strictObject({ action: z.literal('private'), playerIds: z.array(UuidSchema).max(20) }),
]);
export type VoiceCommand = z.infer<typeof VoiceCommandSchema>;

export const VoiceMemberSchema = z.strictObject({
  playerId: UuidSchema,
  /** Muda a cada entrada na voz. */
  session: UuidSchema,
  muted: z.boolean(),
  silenced: z.boolean(),
  /** Se quem recebe esta lista e este participante se ouvem agora. */
  audible: z.boolean(),
});
export type VoiceMember = z.infer<typeof VoiceMemberSchema>;

/** A sala como um participante a vê, incluindo ele mesmo. */
export const VoiceRosterSchema = z.strictObject({
  members: z.array(VoiceMemberSchema).max(64),
  /** Quem está na conversa reservada; `null` para quem está fora dela. */
  privateWith: z.array(UuidSchema).max(21).nullable(),
});
export type VoiceRoster = z.infer<typeof VoiceRosterSchema>;

export const VoiceSignalSchema = z.strictObject({ from: UuidSchema, session: UuidSchema, data: VoiceSignalDataSchema });
export type VoiceSignal = z.infer<typeof VoiceSignalSchema>;

export const VoiceAudioSchema = z.strictObject({ from: UuidSchema, data: VoicePacketSchema });
export type VoiceAudio = z.infer<typeof VoiceAudioSchema>;
