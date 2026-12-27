import type { Token } from '../../../shared/protocol';

/** Preserve the selected token's identity while narrowing redacted HP (`null`) to `undefined`. */
export function toTidyNpcToken(token: Token) {
  return {
    ...token,
    hp: token.hp ?? undefined,
  };
}
