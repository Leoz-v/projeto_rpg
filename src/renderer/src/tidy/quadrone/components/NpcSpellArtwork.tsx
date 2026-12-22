import { GameIcon } from './GameIcon';
import { schoolIcon } from '../tabs/SpellbookTab';
import type { MonsterSpellEntry } from '../host-api';

const DAMAGE_ICON: Readonly<Record<string, string>> = {
  acid: 'fa-flask', bludgeoning: 'fa-hammer', cold: 'fa-snowflake', fire: 'fa-fire',
  force: 'fa-burst', lightning: 'fa-bolt', necrotic: 'fa-skull', piercing: 'fa-location-arrow',
  poison: 'fa-skull-crossbones', psychic: 'fa-brain', radiant: 'fa-sun', slashing: 'fa-khanda', thunder: 'fa-wave-square',
};

/** Actual supplied item art wins. The fallback is a native colored glyph based
 * on structured spell effects, using only the already bundled licensed icons. */
export function NpcSpellArtwork({ entry }: { entry: Pick<MonsterSpellEntry, 'presentation'> }) {
  const meta = entry.presentation;
  if (meta?.image) return <img className="item-image" src={meta.image} alt="" />;
  const school = schoolIcon(meta?.school ?? '') ?? 'spell';
  const damage = meta?.damageTypes?.[0];
  const damageIcon = damage && Object.hasOwn(DAMAGE_ICON, damage) ? DAMAGE_ICON[damage] : undefined;
  const condition = meta?.conditionReferences?.[0]?.id;
  const healing = meta?.resolutions?.some(part => part.kind === 'heal' || part.kind === 'revive');
  return <span className="item-image npc-spell-artwork" data-school={school} aria-hidden="true">
    {healing ? <span className="fa-solid fa-hand-holding-heart" /> : damageIcon ? <span className={'fa-solid ' + damageIcon} />
      : <GameIcon name={condition ?? school} />}
  </span>;
}