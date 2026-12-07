import { shapeShiftOf } from 'rules-engine';
import type { ShapeShift } from 'rules-engine/schemas';
import { type IntentData, type PatchOp, type Role, type SessionState, type Token, toPointer } from '../../shared/protocol';
import { notAllowed, type SessionContext, violation } from './context';
import { baseSizeOps, naturalSize } from './size-change';
import { tokenBlock } from './token-block';

/**
 * Shape-Shift dos monstros (nota 0125): as formas do próprio bloco mudam o
 * tamanho do token, os deslocamentos, as defesas e as ações que valem
 * (`shiftedVariant`, pelo `tokenBlock`); o Host guarda qual é a forma. O
 * Misty Escape põe o vampiro na névoa a 0 PV em vez de morrer. Funções do
 * executor da sessão.
 */

type ShiftForm = ShapeShift['forms'][number];

/** O Shape-Shift do bloco do token sem a forma dele (o próprio, ou o da troca de bloco; numa forma de magia, nenhum). */
function shapeShiftOfToken(ctx: SessionContext, token: Token): ShapeShift | undefined {
  if (token.characterId !== null) return undefined;
  const block = tokenBlock((id) => ctx.deps.creature(id), { ...token, shift: null });
  return block ? shapeShiftOf(block)?.shift : undefined;
}

const atZero = (token: Token): boolean => token.hp !== null && token.hp.damage >= token.hp.max;

export function shiftMonster(ctx: SessionContext, playerId: string, role: Role, data: IntentData<'monster.shift'>): PatchOp[] {
  const token = ctx.token(data.tokenId);
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  if (token.dead) throw violation(`${token.name} está morto`);
  const shift = shapeShiftOfToken(ctx, token);
  if (!shift) throw violation(`${token.name} não tem Shape-Shift`);
  const current = token.shift?.formId ?? null;
  if (data.formId === current) throw violation(`${token.name} já está nesta forma`);
  // Misty Escape: a 0 PV na névoa, não volta.
  if (current !== null && current === shift.atZeroHp && atZero(token)) throw violation(`${token.name} a 0 PV não deixa esta forma`);
  const form = data.formId === null ? undefined : shift.forms.find((f) => f.id === data.formId);
  if (data.formId !== null && !form) throw violation('Forma desconhecida no Shape-Shift do monstro');
  return applyShift(ctx, playerId, token, shift, form, []);
}

/** Guarda a forma (ou volta à verdadeira), muda o tamanho do token e publica a entrada. */
function applyShift(ctx: SessionContext, playerId: string, token: Token, shift: ShapeShift, form: ShiftForm | undefined, notes: string[]): PatchOp[] {
  // Sem o Enlarge/Reduce, que entra por cima da forma (nota 0143).
  const trueSize = token.shift?.size ?? naturalSize(token);
  const size = form?.size ?? trueSize;
  const leaving = token.shift ? shift.forms.find((f) => f.id === token.shift?.formId) : undefined;
  const ops: PatchOp[] = [{ op: 'replace', path: toPointer('tokens', token.id, 'shift'), value: form ? { formId: form.id, size: trueSize } : null }, ...baseSizeOps(token, size)];
  ops.push(
    ctx.appendChat({
      kind: 'form_changed',
      ...ctx.entryBase(playerId),
      tokenId: token.id,
      characterName: token.name,
      sourceName: 'Shape-Shift',
      event: form ? (token.shift ? 'changed' : 'started') : 'ended',
      formName: (form ?? leaving)?.name.slice(0, 100) ?? shift.trueForm.name.slice(0, 100),
      notes: [...notes, ...(form?.noActions ? ['Não pode fazer ações; só a troca de forma'] : [])],
    }),
  );
  return ops;
}

/**
 * Misty Escape (nota 0125), depois de cada mudança: o monstro que acabou de
 * morrer a 0 PV, fora da forma de 0 PV, toma essa forma e não morre. No sol
 * ou na água corrente, o mestre marca morto.
 */
export function mistyEscapes(ctx: SessionContext, playerId: string, before: SessionState): PatchOp[] {
  const escaping = Object.values(ctx.current.tokens).filter((t) => t.dead && before.tokens[t.id]?.dead === false && atZero(t));
  return escaping.flatMap((token) => {
    const shift = shapeShiftOfToken(ctx, token);
    const form = shift?.atZeroHp !== undefined ? shift.forms.find((f) => f.id === shift.atZeroHp) : undefined;
    if (!shift || !form || token.shift?.formId === form.id) return [];
    return [
      { op: 'replace' as const, path: toPointer('tokens', token.id, 'dead'), value: false },
      ...applyShift(ctx, playerId, token, shift, form, ['Misty Escape: a 0 PV, vira névoa em vez de morrer (no sol ou na água corrente, o mestre marca morto)']),
    ];
  });
}
