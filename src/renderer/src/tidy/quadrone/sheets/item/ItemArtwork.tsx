import { humanizeId } from '../../labels';

interface ItemArtworkProps {
  image?: string | null;
  name: string;
  icon: string;
  rarity?: string;
}

// Quadrone ItemImageBorder geometry; same decorative frame as upstream.
export function ItemArtwork({ image, name, icon, rarity }: ItemArtworkProps) {
  const rarityClass = rarity ? ` rarity ${rarity.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : '';
  return (
    <div>
      <div className={`item-image-container${rarityClass}`}>
        {image ? (
          <img className="item-image" src={image} alt={name} />
        ) : (
          <div className="item-image item-artwork-placeholder" role="img" aria-label={name}>
            <i className={icon} aria-hidden="true" />
          </div>
        )}
        <div className="item-image-border" aria-hidden="true">
          <svg viewBox="0 0 112 107" preserveAspectRatio="xMidYMid meet" fill="none" stroke="var(--filigree-border-color, var(--t5e-color-gold))">
            <path d="M111.5 98.5V7.5L105 1H102" />
            <path d="M0.5 98.5V7.5L7 1H10" />
            <path d="M0.500009 8.5L0.500001 99.5L7 106L10 106" />
            <path d="M111.5 8.5L111.5 99.5L105 106L102 106" />
            <path d="M3 8.5L10 1.5H102L109 8.5V98.5L102 105.5H10L3 98.5V8.5Z" strokeWidth="2" />
            <path d="M101.5 1C105.5 4 110.5 2.5 110.5 2.5C110.5 2.5 109.5 5 109.5 10" />
            <path d="M10.5 1C6.5 4 1.5 2.5 1.5 2.5C1.5 2.5 2.5 5 2.5 10" />
            <path d="M101.5 106C105.5 103 110.5 104.5 110.5 104.5C110.5 104.5 109.5 102 109.5 97" />
            <path d="M10.5 106C6.5 103 1.5 104.5 1.5 104.5C1.5 104.5 2.5 102 2.5 97" />
          </svg>
        </div>
      </div>
      {rarity && (
        <div className="item-rarity-container">
          <div className={`item-rarity-text${rarityClass}`}>{humanizeId(rarity)}</div>
        </div>
      )}
    </div>
  );
}
