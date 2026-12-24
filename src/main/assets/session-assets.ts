import type { SessionState } from '../../shared/protocol';

/** Use a visão filtrada de quem pede o download, ou o estado completo para recuperação. */
export function sessionAssets(state: SessionState): Set<string> {
  const hashes = [
    ...(state.compendiumPackages ?? []).flatMap(pkg => pkg.shards),
    ...Object.values(state.maps).flatMap(m => [
      m.background, m.scene3d, ...m.pins.map(p => p.content.kind === 'image' ? p.content.image : null),
    ]),
    ...Object.values(state.tokens).flatMap(t => [t.image, t.npcPortrait]),
    ...Object.values(state.characters).map(c => c.portrait),
    ...Object.values(state.content ?? {}).map(record => record.artwork),
    ...Object.values(state.encounters ?? {}).flatMap(e => [e.image, ...(e.combatPlan?.events ?? []).map(event => event.image), ...(e.blueprint?.variants ?? []).flatMap(v => (v.combatPlan?.events ?? []).map(event => event.image))]),
    ...Object.keys(state.mapEffects?.sounds ?? {}),
    ...(state.combat?.combatants ?? []).map(c => c.event?.image),
  ];
  return new Set(hashes.filter((hash): hash is string => !!hash));
}
