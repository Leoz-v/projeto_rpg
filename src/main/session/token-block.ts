import { shiftedCreature } from 'rules-engine';
import type { Creature } from 'rules-engine/schemas';
import type { Token } from '../../shared/protocol';

/**
 * O bloco de um token de monstro (nota 0124): o do compêndio ou, numa forma, o
 * da forma por cima dele (`shiftedCreature`). Ataques, salvaguardas, CA,
 * deslocamentos, sentidos, defesas e ações vêm daqui; os PV são do token.
 */
export function tokenBlock(creature: (id: string) => Creature | undefined, token: Pick<Token, 'monsterId' | 'form'>): Creature | undefined {
  const own = token.monsterId !== null ? creature(token.monsterId) : undefined;
  const { form } = token;
  if (!own || !form) return own;
  const shape = creature(form.monsterId);
  return shape ? shiftedCreature(own, shape, { mental: form.keepMental, type: form.takesType !== true }) : own;
}
