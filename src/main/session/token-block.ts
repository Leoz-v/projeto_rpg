import { shiftedCreature, shiftedVariant } from 'rules-engine';
import type { Creature } from 'rules-engine/schemas';
import type { Token } from '../../shared/protocol';

/**
 * O bloco de um token de monstro (notas 0124 e 0125): o do compêndio, na
 * forma do próprio Shape-Shift (`shift`); numa forma de magia, o da forma por
 * cima dele (`shiftedCreature`); na troca de bloco (Incubus Form), o outro
 * bloco inteiro. Ataques, salvaguardas, CA, deslocamentos, sentidos, defesas e
 * ações vêm daqui; os PV são do token.
 */
export function tokenBlock(creature: (id: string) => Creature | undefined, token: Pick<Token, 'monsterId' | 'form' | 'shift'>): Creature | undefined {
  const own = token.monsterId !== null ? creature(token.monsterId) : undefined;
  if (!own) return undefined;
  const { form } = token;
  const shift = token.shift?.formId;
  if (!form) return shiftedVariant(own, shift);
  const shape = creature(form.monsterId);
  if (!shape) return shiftedVariant(own, shift);
  if (form.swap) return shiftedVariant(shape, shift);
  return shiftedCreature(own, shape, { mental: form.keepMental, type: form.takesType !== true });
}
