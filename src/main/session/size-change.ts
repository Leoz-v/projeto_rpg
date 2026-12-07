import { resizedToken } from 'rules-engine/space';
import { type PatchOp, type Token, toPointer } from '../../shared/protocol';
import type { SessionContext } from './context';
import { spellEffectsOf } from './spell-modifiers';

/**
 * O tamanho mudado por efeito (Enlarge/Reduce e as poções; nota 0143). O
 * token guarda em `resized` o tamanho de antes e o posto; depois de cada
 * mudança, o Host confere os efeitos de tamanho e muda ou devolve o token.
 * Funções do executor da sessão (`HostSession`), sobre o `SessionContext`.
 */

/** O tamanho do token sem o efeito de tamanho. */
export function naturalSize(token: Token): Token['size'] {
  return token.resized && token.resized.to === token.size ? token.resized.from : token.size;
}

/**
 * Põe o tamanho de base do token (a forma, o Shape-Shift, a volta deles):
 * o efeito de tamanho entra por cima depois, em `resizedTokens`.
 */
export function baseSizeOps(token: Token, size: Token['size']): PatchOp[] {
  const ops: PatchOp[] = [];
  if (token.resized) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'resized'), value: null });
  if (token.size !== size) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'size'), value: size });
  return ops;
}

/** Os passos de tamanho dos efeitos de magia e de item do token. */
function sizeSteps(ctx: SessionContext, token: Token): number {
  return spellEffectsOf(ctx, token).reduce((sum, { effect }) => sum + (effect.type === 'size_change' ? effect.steps : 0), 0);
}

/** Depois de cada mudança: cada token com o tamanho dos efeitos que valem nele. */
export function resizedTokens(ctx: SessionContext): PatchOp[] {
  const ops: PatchOp[] = [];
  for (const token of Object.values(ctx.current.tokens)) {
    const next = resizedToken(token, sizeSteps(ctx, token));
    if (next.size !== token.size) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'size'), value: next.size });
    const same = next.resized === token.resized || (next.resized !== null && token.resized !== null && next.resized.from === token.resized.from && next.resized.to === token.resized.to);
    if (!same) ops.push({ op: 'replace', path: toPointer('tokens', token.id, 'resized'), value: next.resized });
  }
  return ops;
}
