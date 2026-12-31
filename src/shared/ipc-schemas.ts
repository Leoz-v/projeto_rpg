import { z } from 'zod';
import { NameSchema, UuidSchema } from './protocol/common';
import { MAX_PLAYERS } from './protocol/constants';

/**
 * Schemas Zod dos payloads de IPC. Usados no processo main para validar tudo
 * o que entra e sai. O preload e o renderer importam só os tipos (`./ipc`).
 */
export const AppInfoSchema = z.object({
  appVersion: z.string(),
  protocolVersion: z.number().int().positive(),
  rulesEngineVersion: z.string(),
});
export type AppInfo = z.infer<typeof AppInfoSchema>;

export const IpcErrorSchema = z.object({
  /** `table_error`: falha esperada (porta ocupada, Host recusou, imagem inválida), com mensagem para a tela. */
  code: z.enum(['invalid_payload', 'table_error', 'internal_error']),
  message: z.string(),
});
export type IpcError = z.infer<typeof IpcErrorSchema>;

const PasswordSchema = z.string().min(1).max(100);

const PortSchema = z.int().min(1024).max(65535);

const MaxPlayersSchema = z.int().min(1).max(MAX_PLAYERS);

/** Campanha a hospedar: uma nova (cria o `<campanha>.db`) ou uma já hospedada nesta máquina. */
export const CampaignChoiceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('new'), name: NameSchema }),
  z.strictObject({ kind: z.literal('existing'), id: UuidSchema }),
]);
export type CampaignChoice = z.infer<typeof CampaignChoiceSchema>;

export const HostTableRequestSchema = z.strictObject({
  campaign: CampaignChoiceSchema,
  displayName: NameSchema,
  port: PortSchema.optional(),
  password: PasswordSchema.optional(),
  maxPlayers: MaxPlayersSchema.optional(),
});
export type HostTableRequest = z.infer<typeof HostTableRequestSchema>;

const HOST_PATTERN = '(?:\\[[0-9a-fA-F:]+\\]|[A-Za-z0-9](?:[A-Za-z0-9.-]{0,253}[A-Za-z0-9])?)';
const BARE_HOST_ADDRESS_RE = new RegExp(`^${HOST_PATTERN}(?::(\\d{1,5}))?$`);
const TLS_HOST_ADDRESS_RE = new RegExp(`^(?:https|wss):\\/\\/${HOST_PATTERN}(?::(\\d{1,5}))?(?:\\/(?:[A-Za-z0-9._~-]+(?:\\/[A-Za-z0-9._~-]+)*\\/?)?)?$`, 'i');

function isValidHostAddress(value: string): boolean {
  const match = BARE_HOST_ADDRESS_RE.exec(value) ?? TLS_HOST_ADDRESS_RE.exec(value);
  if (!match) return false;
  const port = match[1];
  if (port === undefined) return true;
  const parsed = Number(port);
  return parsed >= 1 && parsed <= 65535;
}

/**
 * Endereço do Host: IPv4, nome ou `[IPv6]` com porta opcional (`100.64.0.7:47820`),
 * ou URL `https://` / `wss://` de túnel/proxy TLS (`https://….trycloudflare.com`).
 */
export const HostAddressSchema = z
  .string()
  .trim()
  .max(2048, 'Endereço inválido')
  .refine(isValidHostAddress, 'Endereço inválido');

export const JoinTableRequestSchema = z.strictObject({
  address: HostAddressSchema,
  returningPlayerId: UuidSchema.optional(),
  displayName: NameSchema,
  password: PasswordSchema.optional(),
});
export type JoinTableRequest = z.infer<typeof JoinTableRequestSchema>;

/** Preferências da tela inicial, guardadas no `app.db` para preencher os formulários. */
export const PreferencesSchema = z.strictObject({
  displayName: NameSchema.optional(),
  lastAddress: HostAddressSchema.optional(),
  lastPort: PortSchema.optional(),
  lastMaxPlayers: MaxPlayersSchema.optional(),
  asset3dFolders: z.array(z.string().min(1).max(1024)).max(50).optional(),
});
export type Preferences = z.infer<typeof PreferencesSchema>;

/** A janela do próprio cliente; tela cheia é estado atual, não uma regra da mesa. */
export const WindowStartupModeSchema = z.enum(['normal', 'maximized']);
export type WindowStartupMode = z.infer<typeof WindowStartupModeSchema>;

export const WindowInterfaceScaleSchema = z.union([
  z.literal(80), z.literal(90), z.literal(100), z.literal(110), z.literal(125), z.literal(150),
]);
export type WindowInterfaceScale = z.infer<typeof WindowInterfaceScaleSchema>;

export const WindowDisplaySchema = z.strictObject({
  fullscreen: z.boolean(),
  showMenuBar: z.boolean(),
  startupMode: WindowStartupModeSchema,
  interfaceScale: WindowInterfaceScaleSchema,
  rememberPlacement: z.boolean(),
});
export type WindowDisplay = z.infer<typeof WindowDisplaySchema>;
export const WindowDisplayPatchSchema = WindowDisplaySchema.partial();
export type WindowDisplayPatch = z.infer<typeof WindowDisplayPatchSchema>;
