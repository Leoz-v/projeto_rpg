import { useEffect, useState } from 'react';
import { npcBlockKey, type NpcDefenseView, type NpcResolvedBlock, type NpcRollPreview } from '../../../shared/ipc';
import type { Token, SessionState } from '../../../shared/protocol';

type View = { effectiveDefenses?: NpcDefenseView; effectiveDefensesStatus?: 'loading' | 'unavailable'; resolved?: NpcResolvedBlock; rollPreviews?: NpcRollPreview[]; };
/** Ignore resultados atrasados e não mantenha dados de um token cuja permissão mudou. */
export function useNpcDefenseView(token: Token, enabled: boolean, state?: SessionState): View {
  const tokens = state?.tokens;
  const characters = state?.characters;
  const combat = state?.combat;
  const templates = state?.templates;
  const maps = state?.maps;
  const content = state?.content;
  const homebrewRules = state?.homebrewRules;
  const [loaded, setLoaded] = useState<{ token: Token; tokens: typeof tokens; characters: typeof characters; combat: typeof combat; templates: typeof templates; maps: typeof maps; content: typeof content; homebrewRules: typeof homebrewRules; value: NpcDefenseView | null } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const finish = (value: NpcDefenseView | null) => { if (active) setLoaded({ token, tokens, characters, combat, templates, maps, content, homebrewRules, value }); };
    void window.vtt.npcDefenses(token.id).then(result => { finish(result.ok ? result.value : null); }, () => { finish(null); });
    return () => { active = false; };
  }, [token, enabled, tokens, characters, combat, templates, maps, content, homebrewRules]);
  if (!enabled) return {};
  // A block is stable across HP/resource changes, but never across forms,
  // token identities or permission changes. Effective defenses stay snapshot-specific.
  const candidate = loaded?.value?.resolved;
  const resolved = candidate?.key === npcBlockKey(token) ? candidate : undefined;
  if (loaded?.token !== token || loaded.tokens !== tokens || loaded.characters !== characters || loaded.combat !== combat || loaded.templates !== templates || loaded.maps !== maps || loaded.content !== content || loaded.homebrewRules !== homebrewRules) return { resolved, effectiveDefensesStatus: 'loading' };
  if (loaded.value?.resolved && !resolved) return { effectiveDefensesStatus: 'unavailable' };
  return loaded.value ? { effectiveDefenses: loaded.value, resolved, rollPreviews: loaded.value.rollPreviews } : { effectiveDefensesStatus: 'unavailable' };
}
