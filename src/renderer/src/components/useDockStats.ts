import { useEffect, useState } from 'react';
import { availableUses } from 'rules-engine/resources';
import type { SessionCharacter, Token } from '../../../shared/protocol';

interface DockStats {
  ac: number;
  speed: number;
  resources: { id: string; name: string; value: number; max: number }[];
}

async function loadStats(actor: SessionCharacter | undefined, monsterId: string | null): Promise<DockStats | null> {
  if (actor) {
    const result = await window.vtt.characterSheet(actor.id);
    const sheet = result.ok ? result.value.sheet : null;
    if (sheet) return {
      ac: sheet.ac.total,
      speed: sheet.speed.walk.total,
      resources: sheet.resources.filter(r => r.max > 0).map(r => ({
        id: r.id, name: r.name, value: availableUses(r.max, actor.resourcesSpent, r.id), max: r.max,
      })),
    };
  } else if (monsterId) {
    const result = await window.vtt.monsterBlock(monsterId);
    const block = result.ok ? result.value?.creature : undefined;
    if (block) return { ac: block.ac, speed: block.speed.walk, resources: [] };
  }
  return null;
}

export function useDockStats(token: Token, actor: SessionCharacter | undefined, enabled: boolean) {
  const [stats, setStats] = useState<DockStats | null>(null);
  const monsterId = token.form?.monsterId ?? token.monsterId;
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void loadStats(actor, monsterId).then(value => {
      if (current) setStats(value);
    }, () => { if (current) setStats(null); });
    return () => { current = false; };
  }, [enabled, actor, monsterId]);
  return enabled ? stats : null;
}
