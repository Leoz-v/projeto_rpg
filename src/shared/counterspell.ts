import type { ChatEntry } from './protocol';

/** Registros antigos só permitem recuperar o círculo com segurança para
 * espaços comuns e conjurações de personagem sem item nem Pacto. */
export function effectiveCastLevel(entry: Extract<ChatEntry, { kind: 'spell_cast' }>): number | undefined {
  if (entry.castLevel !== undefined) return entry.castLevel;
  if (typeof entry.using === 'object') {
    return 'slot' in entry.using && entry.using.slot !== 'pact' ? entry.using.slot.level : undefined;
  }
  return entry.characterId !== undefined ? entry.level : undefined;
}
