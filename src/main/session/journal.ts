import { MAX_JOURNAL_ENTRIES, toPointer, type IntentData, type PatchOp, type Role } from '../../shared/protocol';
import { type SessionContext, violation } from './context';

type JournalMutation =
  | { kind: 'journal.create'; data: IntentData<'journal.create'> }
  | { kind: 'journal.update'; data: IntentData<'journal.update'> }
  | { kind: 'journal.remove'; data: IntentData<'journal.remove'> };

/** Somente dono/mestre altera; revisão por entrada evita edições e exclusões obsoletas. */
export function mutateJournal(ctx: SessionContext, playerId: string, role: Role, intent: JournalMutation): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, intent.data.characterId);
  const journal = character.journal ?? [];
  const path = toPointer('characters', character.id, 'journal');
  if (intent.kind === 'journal.create') {
    if (journal.length >= MAX_JOURNAL_ENTRIES) throw violation(`No máximo ${MAX_JOURNAL_ENTRIES} anotações por personagem`);
    const entry = { ...intent.data.entry, id: ctx.deps.newId(), revision: 1, updatedAt: ctx.deps.now() };
    // Estados antigos podem não ter o array.
    return character.journal === undefined
      ? [{ op: 'add', path, value: [entry] }]
      : [{ op: 'add', path: toPointer('characters', character.id, 'journal', 0), value: entry }];
  }
  const { entryId, expectedRevision } = intent.data;
  const index = journal.findIndex((entry) => entry.id === entryId);
  const current = journal[index];
  if (!current) throw violation('Anotação não encontrada');
  if (current.revision !== expectedRevision) throw violation('Anotação alterada por outro editor; revise a versão atual.');
  const entryPath = toPointer('characters', character.id, 'journal', index);
  if (intent.kind === 'journal.remove') return [{ op: 'remove', path: entryPath }];
  return [{ op: 'replace', path: entryPath, value: { ...intent.data.entry, id: current.id, revision: current.revision + 1, updatedAt: ctx.deps.now() } }];
}
