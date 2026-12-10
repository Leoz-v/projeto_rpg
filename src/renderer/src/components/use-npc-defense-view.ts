import { useEffect, useState } from 'react';
import { npcBlockKey, type NpcDefenseView, type NpcResolvedBlock } from '../../../shared/ipc';
import type { Token } from '../../../shared/protocol';

type View = { effectiveDefenses?: NpcDefenseView; effectiveDefensesStatus?: 'loading' | 'unavailable'; resolved?: NpcResolvedBlock; };
/** Ignore resultados atrasados e não mantenha dados de um token cuja permissão mudou. */
export function useNpcDefenseView(token: Token, enabled: boolean): View {
  const [loaded, setLoaded] = useState<{ token: Token; value: NpcDefenseView | null } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const finish = (value: NpcDefenseView | null) => { if (active) setLoaded({ token, value }); };
    void window.vtt.npcDefenses(token.id).then(result => { finish(result.ok ? result.value : null); }, () => { finish(null); });
    return () => { active = false; };
  }, [token, enabled]);
  if (!enabled) return {};
  // A block is stable across HP/resource changes, but never across forms,
  // token identities or permission changes. Effective defenses stay snapshot-specific.
  const candidate = loaded?.value?.resolved;
  const resolved = candidate?.key === npcBlockKey(token) ? candidate : undefined;
  if (loaded?.token !== token) return { resolved, effectiveDefensesStatus: 'loading' };
  if (loaded.value?.resolved && !resolved) return { effectiveDefensesStatus: 'unavailable' };
  return loaded.value ? { effectiveDefenses: loaded.value, resolved } : { effectiveDefensesStatus: 'unavailable' };
}
