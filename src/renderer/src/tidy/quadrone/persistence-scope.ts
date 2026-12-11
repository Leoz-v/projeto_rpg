export interface PersistenceScope {
  campaignId: string;
  playerId: string;
}

/** Keep identifiers as separate tuple elements to prevent delimiter collisions.
 * Legacy unscoped records are deliberately not imported: their owner is unknown.
 */
export function scopedStorageKey(
  namespace: string,
  scope: PersistenceScope,
  ...parts: string[]
): string {
  return `${namespace}:v2:${JSON.stringify([scope.campaignId, scope.playerId, ...parts])}`;
}

/** CSS-safe, collision-free representation of the campaign and player tuple. */
export function themeScopeAttribute(scope: PersistenceScope): string {
  const value = JSON.stringify([scope.campaignId, scope.playerId]);
  return value.split('').map((char) => char.charCodeAt(0).toString(16).padStart(4, '0')).join('');
}
