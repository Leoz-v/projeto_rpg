/** Separate local preference drags from item transfers and section drags. */
export const FAVORITE_SORT_MIME = 'application/x-tidy5e-favorite-sort';

export function favoriteDropPosition(y: number, top: number, height: number): 'before' | 'after' {
  return y < top + height / 2 ? 'before' : 'after';
}

/** Keep every persisted identity, including temporarily unavailable favorites.
 * Never add a missing ID or remove another entry during a reorder. */
export function moveFavorite(current: ReadonlySet<string>, id: string, targetId: string, position: 'before' | 'after'): ReadonlySet<string> {
  if (id === targetId || !current.has(id) || !current.has(targetId)) return current;
  const original = [...current];
  const next = original.filter(entry => entry !== id);
  const target = next.indexOf(targetId);
  next.splice(target + (position === 'after' ? 1 : 0), 0, id);
  return next.every((entry, index) => entry === original[index]) ? current : new Set(next);
}

export const PIN_SORT_MIME='application/x-tidy5e-pin-sort';
export type FavoritePosition='before'|'after';
export function sameFavoriteOrder(a:readonly string[],b:readonly string[]):boolean {
  return a.length===b.length&&a.every((id,i)=>id===b[i]);
}
export function favoriteOrderNeighbor(visible:readonly string[],id:string,direction:-1|1):string|undefined {
  const index=visible.indexOf(id);
  return index<0?undefined:visible[index+direction];
}
/** A drag must still refer to the same visible and persisted ordering. */
export function canReorderFavorites(current:ReadonlySet<string>,visible:readonly string[],id:string,target:string):boolean {
  return id!==target&&current.has(id)&&current.has(target)&&visible.filter(key=>key===id).length===1&&visible.filter(key=>key===target).length===1;
}
