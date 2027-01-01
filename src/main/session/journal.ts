import { MAX_JOURNAL_ENTRIES, toPointer, type CharacterJournalEntry, type JournalDraft, type IntentData, type PatchOp, type Role } from '../../shared/protocol';
import { type SessionContext, notAllowed, violation } from './context';

type JournalMutation =
  | { kind: 'journal.create'; data: IntentData<'journal.create'> }
  | { kind: 'journal.update'; data: IntentData<'journal.update'> }
  | { kind: 'journal.remove'; data: IntentData<'journal.remove'> };

type NpcJournalMutation =
  | { kind: 'npc.journal.create'; data: IntentData<'npc.journal.create'> }
  | { kind: 'npc.journal.update'; data: IntentData<'npc.journal.update'> }
  | { kind: 'npc.journal.remove'; data: IntentData<'npc.journal.remove'> }
  | { kind: 'npc.journal.reorder'; data: IntentData<'npc.journal.reorder'> };

function createEntry(ctx: SessionContext, journal: readonly CharacterJournalEntry[], draft: JournalDraft): CharacterJournalEntry {
  if (journal.length >= MAX_JOURNAL_ENTRIES) throw violation('Limite de anotações atingido');
  return { ...draft, id: ctx.deps.newId(), revision: 1, updatedAt: ctx.deps.now() };
}
function currentEntry(journal: readonly CharacterJournalEntry[], id: string, expectedRevision: number) {
  const index = journal.findIndex(entry => entry.id === id);
  const current = journal[index];
  if (!current) throw violation('Anotação não encontrada');
  if (current.revision !== expectedRevision) throw violation('Anotação alterada por outro editor; revise a versão atual.');
  return { index, current };
}
function updateEntry(ctx: SessionContext, current: CharacterJournalEntry, draft: JournalDraft): CharacterJournalEntry {
  return { ...draft, id: current.id, revision: current.revision + 1, updatedAt: ctx.deps.now() };
}

/** Um patch integral do diário de NPC permite projetar somente as páginas compartilhadas para outros jogadores. */
export function mutateNpcJournal(ctx: SessionContext, playerId: string, role: Role, intent: NpcJournalMutation): PatchOp[] {
  const { root, token } = ctx.npcSheet(intent.data.tokenId);
  if (role !== 'gm' && !ctx.controls(playerId, token)) throw notAllowed('Você não controla este token');
  if (token.characterId !== null || token.monsterId === null) throw violation('Diário disponível apenas para criaturas independentes');
  const journal = [...(token.npcJournal ?? [])];
  if (intent.kind === 'npc.journal.create') journal.unshift(createEntry(ctx, journal, intent.data.entry));
  else if (intent.kind === 'npc.journal.reorder') {
    const { expectedOrder, order } = intent.data;
    const currentOrder = journal.map(entry => entry.id);
    if (JSON.stringify(currentOrder) !== JSON.stringify(expectedOrder)) throw violation('A ordem do diário mudou; atualize a ficha');
    if (order.length !== journal.length || order.some(id => !currentOrder.includes(id))) throw violation('Ordem de páginas inválida');
    journal.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    return [{ op: 'add', path: toPointer(root, token.id, 'npcJournal'), value: journal }];
  } else {
    const { index, current } = currentEntry(journal, intent.data.entryId, intent.data.expectedRevision);
    if (intent.kind === 'npc.journal.remove') journal.splice(index, 1);
    else journal[index] = updateEntry(ctx, current, intent.data.entry);
  }
  return [{ op: 'add', path: toPointer(root, token.id, 'npcJournal'), value: journal }];
}

/** Somente dono/mestre altera; revisão por entrada evita edições e exclusões obsoletas. */
export function mutateJournal(ctx: SessionContext, playerId: string, role: Role, intent: JournalMutation): PatchOp[] {
  const character = ctx.ownCharacter(playerId, role, intent.data.characterId);
  const journal = character.journal ?? [];
  const path = toPointer('characters', character.id, 'journal');
  if (intent.kind === 'journal.create') {
    const entry = createEntry(ctx, journal, intent.data.entry);
    // Estados antigos podem não ter o array.
    return character.journal === undefined
      ? [{ op: 'add', path, value: [entry] }]
      : [{ op: 'add', path: toPointer('characters', character.id, 'journal', 0), value: entry }];
  }
  const { entryId, expectedRevision } = intent.data;
  const { index, current } = currentEntry(journal, entryId, expectedRevision);
  const entryPath = toPointer('characters', character.id, 'journal', index);
  if (intent.kind === 'journal.remove') return [{ op: 'remove', path: entryPath }];
  return [{ op: 'replace', path: entryPath, value: updateEntry(ctx, current, intent.data.entry) }];
}
