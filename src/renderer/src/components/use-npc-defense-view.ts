import { useEffect, useState } from 'react';
import type { NpcDefenseView } from '../../../shared/ipc';
import type { Token } from '../../../shared/protocol';

type View = { effectiveDefenses?: NpcDefenseView; effectiveDefensesStatus?: 'loading' | 'unavailable' };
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
  if (loaded?.token !== token) return { effectiveDefensesStatus: 'loading' };
  return loaded.value ? { effectiveDefenses: loaded.value } : { effectiveDefensesStatus: 'unavailable' };
}
