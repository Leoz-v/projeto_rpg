import { isDeepStrictEqual } from 'node:util';
import type { ContentPayload, SessionState } from '../../shared/protocol';
import type { StudioRevisionPreview } from '../../shared/compendium-studio';

const identity = (entry: ContentPayload): string => entry.kind + ':' + entry.definition.id;

function compare(before: readonly ContentPayload[], after: readonly ContentPayload[]) {
  const old = new Map(before.map(entry => [identity(entry), entry]));
  const next = new Map(after.map(entry => [identity(entry), entry]));
  const removed = before.filter(entry => !next.has(identity(entry)));
  const changed = before.filter(entry => next.has(identity(entry)) && !isDeepStrictEqual(entry, next.get(identity(entry))));
  return { added: after.filter(entry => !old.has(identity(entry))).length, removed, changed,
    unchanged: before.length - removed.length - changed.length };
}

export function studioRevisionSummary(before: readonly ContentPayload[], after: readonly ContentPayload[]): StudioRevisionPreview {
  const diff = compare(before, after);
  return { added: diff.added, removed: diff.removed.length, changed: diff.changed.length, unchanged: diff.unchanged };
}

/** Identidades exatas, inclusive o ID da magia nos blocos montados. Nunca
 * interpreta texto livre nem procura substrings. */
function visitReferences(root: unknown, visit: (id: string) => void): void {
  const stack: unknown[] = [root];
  while (stack.length) {
    const value = stack.pop();
    if (typeof value === 'string') {
      visit(value);
      const spell = /^spell_block:([^:]+):/.exec(value)?.[1];
      if (spell) visit(spell);
    } else if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        visit(key);
        stack.push(child);
      }
    }
  }
}

/** Protege referências transitivas conservadoramente. Não migra valores
 * mecânicos novos para inventários, fichas ou recursos já materializados. */
export function studioRevisionProblem(state: SessionState, before: readonly ContentPayload[], after: readonly ContentPayload[]): string | undefined {
  if (state.combat !== null || Object.keys(state.pendingAttacks).length || Object.keys(state.pendingSaves).length) {
    return 'Encerre o combate e as ações pendentes antes de trocar uma revisão.';
  }
  const overrides = new Set(Object.values(state.content ?? {}).filter(record => record.status === 'published').map(identity));
  const old = before.filter(entry => !overrides.has(identity(entry)));
  const next = after.filter(entry => !overrides.has(identity(entry)));
  const { removed, changed } = compare(old, next);
  const remaining = new Set(next.map(entry => entry.definition.id));
  const missing = new Set(removed.filter(entry => !remaining.has(entry.definition.id)).map(entry => entry.definition.id));
  const affected = new Set([...removed, ...changed].map(entry => entry.definition.id));
  if (!affected.size) return undefined;

  // Uma regra que permanece no catálogo não pode apontar para uma removida.
  for (const entry of next) {
    let missingId: string | undefined;
    visitReferences(entry.definition, id => { if (missing.has(id)) missingId ??= id; });
    if (missingId) return 'Uma regra do pacote depende de uma entrada removida: ' + missingId;
  }

  // Grafo reverso das regras anteriores: uma criatura usada pode depender
  // de uma magia alterada, mesmo sem o ID da magia no token.
  const ids = new Set(old.map(entry => entry.definition.id));
  const reverse = new Map<string, Set<string>>();
  for (const entry of old) {
    const owner = entry.definition.id;
    visitReferences(entry.definition, id => {
      if (id === owner || !ids.has(id)) return;
      let dependents = reverse.get(id);
      if (!dependents) { dependents = new Set(); reverse.set(id, dependents); }
      dependents.add(owner);
    });
  }
  const queue = [...affected];
  for (const id of queue) {
    for (const dependent of reverse.get(id) ?? []) {
      if (!affected.has(dependent)) { affected.add(dependent); queue.push(dependent); }
    }
  }
  let reference: string | undefined;
  for (const [key, value] of Object.entries(state)) {
    if (key === 'compendiumPackages' || key === 'chat') continue;
    visitReferences(value, id => { if (affected.has(id)) reference ??= id; });
    if (reference) return 'Uma entrada alterada ou removida ainda está em uso: ' + reference;
  }
  return undefined;
}
