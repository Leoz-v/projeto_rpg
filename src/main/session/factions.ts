import { MAX_FACTIONS, toPointer, type Intent, type PatchOp, type RegisteredFaction, type Role } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

type FactionIntent = Extract<Intent, { kind: 'faction.create' | 'faction.update' | 'faction.remove' | 'faction.relation' }>;

/** Facções públicas; o mestre controla dados, membros, renome e relações. */
export function mutateFaction(ctx: SessionContext, role: Role, intent: FactionIntent): PatchOp[] {
  ctx.requireGm(role);
  const factions = ctx.current.factions ?? {};
  const checkMembers = (members: RegisteredFaction['members']) => {
    if (members.some((member) => !ctx.current.characters[member.characterId])) throw violation('Personagem não encontrado');
  };
  if (intent.kind === 'faction.create') {
    if (Object.keys(factions).length >= MAX_FACTIONS) throw violation('Limite de facções atingido');
    checkMembers(intent.data.members);
    const faction: RegisteredFaction = { ...intent.data, id: ctx.deps.newId(), revision: 1, relationships: {} };
    return [{ op: 'add', path: '/factions', value: { ...factions, [faction.id]: faction } }];
  }

  const current = factions[intent.data.factionId];
  if (!current) throw violation('Facção não encontrada');
  if (current.revision !== intent.data.expectedRevision) throw violation('Facção alterada; revise a versão atual');
  const replace = (faction: RegisteredFaction, changes: Partial<RegisteredFaction>): PatchOp => ({
    op: 'replace', path: toPointer('factions', faction.id),
    value: { ...faction, ...changes, revision: faction.revision + 1 },
  });
  if (intent.kind === 'faction.update') {
    const { name, motto, description, members, visibility, memberVisibility } = intent.data;
    checkMembers(members);
    return [replace(current, { name, motto, description, members, visibility: visibility ?? current.visibility ?? 'public', memberVisibility: memberVisibility ?? current.memberVisibility ?? 'all' })];
  }
  if (intent.kind === 'faction.remove') {
    // Remover as referências recíprocas na mesma transação do Host.
    const cleanup = Object.values(factions).filter((f) => f.id !== current.id && Object.hasOwn(f.relationships, current.id)).map((f) => {
      const relationships = Object.fromEntries(Object.entries(f.relationships).filter(([id]) => id !== current.id));
      return replace(f, { relationships });
    });
    return [...cleanup, { op: 'remove', path: toPointer('factions', current.id) }];
  }
  const { otherId, otherExpectedRevision, relation } = intent.data;
  const other = factions[otherId];
  if (!other || current.id === other.id) throw violation('Escolha outra facção existente');
  if (other.revision !== otherExpectedRevision) throw violation('Outra facção alterada; revise a versão atual');
  const relationships = relation === null
    ? Object.fromEntries(Object.entries(current.relationships).filter(([id]) => id !== other.id))
    : { ...current.relationships, [other.id]: relation };
  const reciprocal = relation === null
    ? Object.fromEntries(Object.entries(other.relationships).filter(([id]) => id !== current.id))
    : { ...other.relationships, [current.id]: relation };
  return [replace(current, { relationships }), replace(other, { relationships: reciprocal })];
}
