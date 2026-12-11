import { currentHitPoints } from 'rules-engine/hit-points';
import type { Token } from '../../../shared/protocol';

/** Preserve the selected token's identity and supply current HP for older Tidy builds. */
export function toTidyNpcToken(token: Token) {
  return {
    ...token,
    hp: token.hp === null ? undefined : { ...token.hp, current: currentHitPoints(token.hp.max, token.hp) },
  };
}
