import { z } from 'zod';
import { NameSchema, Sha256Schema, UuidSchema } from './common';
import { ASSET_CHUNK_BYTES, MAX_ASSET_BYTES, MAX_CHAT_HISTORY, MAX_STATE_TRANSFER_BYTES, STATE_CHUNK_BYTES } from './constants';
import { IntentSchema, MapPingDataSchema } from './intents';
import { VoiceAudioSchema, VoiceCommandSchema, VoiceRosterSchema, VoiceSignalSchema } from './voice';
import { ChatEntrySchema, RoleSchema, SessionStateSchema } from './state';

/** Mensagens WebSocket (docs/network-protocol.md, seção 2). */

/** Envelope com `replyTo` opcional. */
const message = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.strictObject({ type: z.literal(type), id: UuidSchema, replyTo: UuidSchema.optional(), payload });
/** Envelope de resposta: `replyTo` obrigatório. */
const reply = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.strictObject({ type: z.literal(type), id: UuidSchema, replyTo: UuidSchema, payload });

export const HandshakeRejectReasonSchema = z.enum(['protocol_mismatch', 'bad_password', 'duplicate_player', 'session_full', 'identity_invalid', 'identity_required', 'identity_unavailable']);
export type HandshakeRejectReason = z.infer<typeof HandshakeRejectReasonSchema>;

/** Texto exibido para cada recusa (seção 2.3). */
export const HANDSHAKE_REJECT_MESSAGES: Record<HandshakeRejectReason, string> = {
  protocol_mismatch: 'Atualize o app',
  bad_password: 'Senha da mesa incorreta',
  duplicate_player: 'Este jogador já está conectado',
  session_full: 'A mesa está cheia',
  identity_invalid: 'Credencial de jogador inválida',
  identity_required: 'Identidade antiga sem credencial. Peça ao mestre para autorizar a chave.',
  identity_unavailable: 'Não foi possível registrar a identidade do jogador',
};

export const IntentRejectCodeSchema = z.enum(['not_allowed', 'rule_violation', 'internal_error']);
export type IntentRejectCode = z.infer<typeof IntentRejectCodeSchema>;
export const ErrorCodeSchema = z.enum(['invalid_message', 'asset_not_found', 'internal_error']);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;
export const AssetMimeSchema = z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'video/webm', 'video/mp4', 'application/json', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/flac', 'model/gltf-binary']);
export type AssetMime = z.infer<typeof AssetMimeSchema>;

/** Operação JSON Patch (RFC 6902), restrita a `add`, `remove` e `replace`. */
const PointerSchema = z.string().regex(/^(\/[^/]*)+$/, 'JSON Pointer inválido');
export const PatchOpSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), path: PointerSchema, value: z.unknown() }),
  z.strictObject({ op: z.literal('remove'), path: PointerSchema }),
  z.strictObject({ op: z.literal('replace'), path: PointerSchema, value: z.unknown() }),
]);
export type PatchOp = z.infer<typeof PatchOpSchema>;

const ProtocolVersionSchema = z.int().positive();
const RevSchema = z.int().nonnegative();

export const HandshakeSchema = message(
  'Handshake',
  z.strictObject({
    protocolVersion: ProtocolVersionSchema,
    appVersion: z.string().min(1),
    playerId: UuidSchema,
    displayName: NameSchema,
    sessionPassword: z.string().min(1).optional(),
  }),
);
export const IdentityPublicKeySchema = z.string().regex(/^[0-9a-f]{88}$/);
export const HandshakeChallengeSchema = reply(
  'HandshakeChallenge',
  z.strictObject({ campaignId: UuidSchema, nonce: Sha256Schema }),
);
export const HandshakeProofSchema = reply(
  'HandshakeProof',
  z.strictObject({ publicKey: IdentityPublicKeySchema, signature: z.string().regex(/^[0-9a-f]{128}$/) }),
);
export const HandshakeAcceptSchema = reply(
  'HandshakeAccept',
  z.strictObject({
    protocolVersion: ProtocolVersionSchema,
    hostAppVersion: z.string().min(1),
    campaignId: UuidSchema,
    campaignName: NameSchema,
    role: RoleSchema,
  }),
);
export const HandshakeRejectSchema = reply(
  'HandshakeReject',
  z.strictObject({ reason: HandshakeRejectReasonSchema, message: z.string().min(1), hostProtocolVersion: ProtocolVersionSchema.optional() }),
);
export const IntentMessageSchema = message('Intent', IntentSchema);
export const IntentResultSchema = reply(
  'IntentResult',
  z.discriminatedUnion('status', [
    z.strictObject({ status: z.literal('applied'), rev: RevSchema }),
    z.strictObject({ status: z.literal('rejected'), code: IntentRejectCodeSchema, message: z.string().min(1) }),
  ]),
);
/** `chatFrom`: posição da primeira entrada de `state.chat` no log completo (janela do chat, nota 0047). */
export const StateSnapshotSchema = message('StateSnapshot', z.strictObject({ rev: RevSchema, state: SessionStateSchema, chatFrom: z.int().nonnegative() }));
export const ChatHistoryRequestSchema = message('ChatHistoryRequest', z.strictObject({ before: z.int().nonnegative(), limit: z.int().min(1).max(MAX_CHAT_HISTORY) }));
export const ChatHistorySchema = reply('ChatHistory', z.strictObject({ from: z.int().nonnegative(), entries: z.array(ChatEntrySchema).max(MAX_CHAT_HISTORY) }));
export const StatePatchSchema = message(
  'StatePatch',
  z
    .strictObject({ rev: RevSchema, baseRev: RevSchema, ops: z.array(PatchOpSchema), chatViewChanged: z.literal(true).optional() })
    .refine((p) => p.rev === p.baseRev + 1, { message: 'rev deve ser baseRev + 1' }),
);
export const StateTransferChunkSchema = message(
  'StateTransferChunk',
  z.strictObject({
    transferId: UuidSchema,
    messageType: z.enum(['StateSnapshot', 'StatePatch']),
    totalBytes: z.int().positive().max(MAX_STATE_TRANSFER_BYTES),
    index: z.int().nonnegative().max(Math.ceil(MAX_STATE_TRANSFER_BYTES / STATE_CHUNK_BYTES) - 1),
    data: z.base64().max(4 * Math.ceil(STATE_CHUNK_BYTES / 3)),
  }),
);
export const AssetRequestSchema = message('AssetRequest', z.strictObject({ sha256: Sha256Schema }));
export const AssetChunkSchema = reply(
  'AssetChunk',
  z
    .strictObject({
      sha256: Sha256Schema,
      mime: AssetMimeSchema,
      totalSize: z.int().positive().max(MAX_ASSET_BYTES),
      index: z.int().nonnegative(),
      count: z.int().positive().max(Math.ceil(MAX_ASSET_BYTES / ASSET_CHUNK_BYTES)),
      data: z.base64(),
    })
    .refine((c) => c.index < c.count, { message: 'index deve ser menor que count' }),
);
export const AssetUploadChunkSchema = message(
  'AssetUploadChunk',
  z
    .strictObject({
      uploadId: UuidSchema,
      sha256: Sha256Schema,
      mime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'video/webm', 'video/mp4']),
      totalSize: z.int().positive().max(MAX_ASSET_BYTES),
      index: z.int().nonnegative(),
      count: z.int().positive().max(Math.ceil(MAX_ASSET_BYTES / ASSET_CHUNK_BYTES)),
      data: z.base64(),
    })
    .refine((c) => c.index < c.count, { message: 'index deve ser menor que count' }),
);
export const AssetUploadAckSchema = reply('AssetUploadAck', z.strictObject({ sha256: Sha256Schema }));
export const MapPingSchema = message('MapPing', MapPingDataSchema.extend({ playerId: UuidSchema }));
export type MapPing = z.infer<typeof MapPingSchema>['payload'];
export const VoiceCommandMessageSchema = message('VoiceCommand', VoiceCommandSchema);
export const VoiceRosterMessageSchema = message('VoiceRoster', VoiceRosterSchema);
export const VoiceSignalMessageSchema = message('VoiceSignal', VoiceSignalSchema);
export const VoiceAudioMessageSchema = message('VoiceAudio', VoiceAudioSchema);
export const PingSchema = message('Ping', z.strictObject({ t: z.int().nonnegative() }));
export const PongSchema = reply('Pong', z.strictObject({ t: z.int().nonnegative() }));
export const ErrorMessageSchema = message('Error', z.strictObject({ code: ErrorCodeSchema, message: z.string().min(1) }));

/** O que o Host aceita de um cliente. */
export const ClientMessageSchema = z.discriminatedUnion('type', [
  HandshakeSchema,
  HandshakeProofSchema,
  IntentMessageSchema,
  ChatHistoryRequestSchema,
  AssetRequestSchema,
  AssetUploadChunkSchema,
  VoiceCommandMessageSchema,
  PingSchema,
  PongSchema,
  ErrorMessageSchema,
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/**
 * O que um cliente aceita do Host. O tipo vem declarado, mensagem por
 * mensagem: inferido da união inteira, ele passa do tamanho que o TypeScript
 * consegue escrever numa declaração (TS7056 nos projetos `composite`).
 */
export type HostMessage =
  | z.infer<typeof HandshakeChallengeSchema>
  | z.infer<typeof HandshakeAcceptSchema>
  | z.infer<typeof HandshakeRejectSchema>
  | z.infer<typeof IntentResultSchema>
  | z.infer<typeof StateSnapshotSchema>
  | z.infer<typeof StatePatchSchema>
  | z.infer<typeof StateTransferChunkSchema>
  | z.infer<typeof ChatHistorySchema>
  | z.infer<typeof AssetChunkSchema>
  | z.infer<typeof AssetUploadAckSchema>
  | z.infer<typeof MapPingSchema>
  | z.infer<typeof VoiceRosterMessageSchema>
  | z.infer<typeof VoiceSignalMessageSchema>
  | z.infer<typeof VoiceAudioMessageSchema>
  | z.infer<typeof PingSchema>
  | z.infer<typeof PongSchema>
  | z.infer<typeof ErrorMessageSchema>;
export const HostMessageSchema: z.ZodType<HostMessage> = z.discriminatedUnion('type', [
  HandshakeChallengeSchema,
  HandshakeAcceptSchema,
  HandshakeRejectSchema,
  IntentResultSchema,
  StateSnapshotSchema,
  StatePatchSchema,
  StateTransferChunkSchema,
  ChatHistorySchema,
  AssetChunkSchema,
  AssetUploadAckSchema,
  MapPingSchema,
  VoiceRosterMessageSchema,
  VoiceSignalMessageSchema,
  VoiceAudioMessageSchema,
  PingSchema,
  PongSchema,
  ErrorMessageSchema,
]);
