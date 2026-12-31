import { useSyncExternalStore } from 'react';
import { z } from 'zod';

/** Preferências de voz deste computador (nota 0398). */
const VoiceSettingsSchema = z.object({
  mode: z.enum(['detect', 'push']).catch('detect'),
  /** `KeyboardEvent.code` da tecla de falar. */
  key: z.string().min(1).max(40).catch('KeyV'),
  sensitivity: z.number().min(0).max(100).catch(50),
  /** Aparelhos escolhidos; vazio usa o padrão do sistema. */
  input: z.string().max(200).catch(''),
  output: z.string().max(200).catch(''),
  /** Volume de cada pessoa, de 0 a 100. */
  volumes: z.record(z.string(), z.number().min(0).max(100)).catch({}),
});
export type VoiceSettings = z.infer<typeof VoiceSettingsSchema>;

const KEY = 'vtt.voice.v1';
const listeners = new Set<() => void>();

export function parseVoiceSettings(saved: string | null): VoiceSettings {
  let value: unknown = {};
  try {
    value = JSON.parse(saved ?? '{}');
  } catch {
    // Texto estragado: vale o padrão.
  }
  const parsed = VoiceSettingsSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : VoiceSettingsSchema.parse({});
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

let current = parseVoiceSettings(typeof localStorage === 'undefined' ? null : read());

export const getVoiceSettings = (): VoiceSettings => current;

export function setVoiceSettings(patch: Partial<VoiceSettings>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Sem armazenamento, vale até fechar a janela.
  }
  for (const listener of listeners) listener();
}

export function onVoiceSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const useVoiceSettings = (): VoiceSettings => useSyncExternalStore(onVoiceSettings, getVoiceSettings);

const KEY_NAMES: Record<string, string> = {
  Space: 'Espaço', ControlLeft: 'Ctrl esquerdo', ControlRight: 'Ctrl direito', ShiftLeft: 'Shift esquerdo', ShiftRight: 'Shift direito',
  AltLeft: 'Alt esquerdo', AltRight: 'Alt direito', Backquote: 'Aspas', CapsLock: 'Caps Lock',
};

export function keyName(code: string): string {
  return KEY_NAMES[code] ?? code.replace(/^(Key|Digit)/, '');
}
