import { ChatTextSchema, StyledChatDiceFormulaSchema, type Intent, LabelSchema } from '../../../shared/protocol';

/**
 * O que o jogador digita no chat vira um `Intent`:
 * - texto comum → `chat.message`;
 * - `/r 2d6+3 Dano` → `dice.roll` pública (o rótulo é opcional);
 * - `/gr 1d20` → `dice.roll` só para o mestre (e para quem rolou).
 */

export type ChatCommand = { ok: true; intent: Intent } | { ok: false; message: string };

export const CHAT_HELP = 'Digite uma mensagem, /r 2d6+3 para rolar ou /gr 1d20 para rolar em segredo para o mestre.';

export function parseChatInput(input: string): ChatCommand {
  const text = input.trim();
  if (text === '') return { ok: false, message: 'Mensagem vazia' };

  if (!text.startsWith('/')) {
    const parsed = ChatTextSchema.safeParse(text);
    return parsed.success ? { ok: true, intent: { kind: 'chat.message', data: { text: parsed.data } } } : { ok: false, message: 'Mensagem longa demais (até 2000 caracteres ou 32000 em descrições compartilhadas)' };
  }

  const [command = '', formula = '', ...rest] = text.split(/\s+/);
  const tray = command === '/tray';
  const visibility = command === '/r' || tray ? 'public' : command === '/gr' ? 'gm' : undefined;
  if (!visibility) return { ok: false, message: `Comando desconhecido. ${CHAT_HELP}` };

  const parsedFormula = StyledChatDiceFormulaSchema.safeParse(formula.toLowerCase());
  if (!parsedFormula.success) return { ok: false, message: 'Fórmula inválida: use algo como 2d6+3 (até 100 dados, de d1 a d100 ou da campanha)' };

  const label = rest.join(' ');
  if (tray) {
    if (label === '') return { ok: true, intent: { kind: 'dice.tray_roll_start', data: { formula: parsedFormula.data } } };
    const parsedLabel = LabelSchema.safeParse(label);
    return parsedLabel.success
      ? { ok: true, intent: { kind: 'dice.tray_roll_start', data: { formula: parsedFormula.data, label: parsedLabel.data } } }
      : { ok: false, message: 'Rótulo longo demais (até 100 caracteres)' };
  }
  if (label === '') return { ok: true, intent: { kind: 'dice.roll', data: { formula: parsedFormula.data, visibility } } };
  const parsedLabel = LabelSchema.safeParse(label);
  if (!parsedLabel.success) return { ok: false, message: 'Rótulo longo demais (até 100 caracteres)' };
  return { ok: true, intent: { kind: 'dice.roll', data: { formula: parsedFormula.data, label: parsedLabel.data, visibility } } };
}
