import type { ContentPayload } from '../../shared/protocol/content';
import type { ActiveStudioPackage } from '../../shared/protocol/studio-packages';
import { studioDefinitionReferences } from './mapping';

/** O Host verifica as identidades nos próprios fragmentos de cada revisão,
 * não em um homônimo, no SRD ou em uma edição homebrew. */
export function studioDependencyProblem(packages: readonly ActiveStudioPackage[],
  entries: (pkg: ActiveStudioPackage) => readonly ContentPayload[]): string | undefined {
  const catalogs = new Map(packages.map(pkg => {
    const records = entries(pkg);
    return [pkg.namespace, { pkg, records, ids: new Set(records.map(entry => entry.kind + ':' + entry.definition.id)) }];
  }));
  for (const { pkg, records, ids } of catalogs.values()) {
    const locks = new Map((pkg.dependencies ?? []).map(lock => [lock.kind + ':' + lock.id, lock]));
    for (const [key, lock] of locks) {
      const provider = catalogs.get(lock.namespace);
      if (!provider || provider.pkg.revision !== lock.revision || lock.namespace === pkg.namespace) {
        return 'Dependência externa exige a revisão ativa: ' + lock.namespace + ' (' + lock.revision.slice(0, 8) + ')';
      }
      if (!provider.ids.has(key)) return 'Destino da dependência externa não encontrado no provedor: ' + lock.id;
    }
    for (const record of records) {
      for (const ref of studioDefinitionReferences(record)) {
        const key = ref.kind + ':' + ref.id;
        if (ref.id.startsWith('homebrew_cst_') && !ids.has(key) && !locks.has(key)) {
          return 'Referência de pacote externo sem trava: ' + ref.id;
        }
      }
    }
  }
  return undefined;
}
