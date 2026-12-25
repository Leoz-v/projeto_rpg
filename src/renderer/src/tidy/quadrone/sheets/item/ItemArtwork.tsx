import { useId, useRef, useState } from 'react';
import { GameIcon } from '../../components/GameIcon';
import { TooltipButton } from '../../tooltips/TooltipButton';
import { itemRarityLabel } from './item-presentation';

interface ItemArtworkProps {
  image?: string | null;
  name: string;
  icon: string;
  rarity?: string;
  gameIcon?: string;
  onEdit?: () => void;
  editDisabled?: boolean;
  spellMethod?: 'spell' | 'pact' | 'atwill' | 'limited' | undefined;
}

// Quadrone ItemImageBorder geometry; same decorative frame as upstream.
export function ItemArtwork(props: ItemArtworkProps) {
  return <ItemArtworkInstance key={props.image ?? ''} {...props}/>;
}

function ItemArtworkInstance({ image, name, icon, rarity, gameIcon, onEdit, editDisabled, spellMethod }: ItemArtworkProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [failed, setFailed] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [viewerFailed, setViewerFailed] = useState(false);
  const close = () => { dialog.current?.close(); setViewing(false); };
  const open = () => { setViewerFailed(false); dialog.current?.showModal(); setViewing(true); };
  const rarityClass = rarity ? ` rarity ${rarity.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : '';
  return (
    <div>
      <div className={`item-image-container${rarityClass}${spellMethod ? " spell-method method-"+(spellMethod === "limited" ? "innate" : spellMethod) : ""}`}>
        {onEdit ? (
          <button type="button" className={`item-image tidy-item-artwork-button tidy-item-artwork-edit${image && !failed ? '' : ' item-artwork-placeholder'}`} aria-label={`Editar arte de ${name}`} title="Editar arte" disabled={editDisabled} onClick={onEdit}>
            {image && !failed ? <img src={image} alt={name} onError={() => setFailed(true)}/> : gameIcon ? <GameIcon name={gameIcon}/> : <i className={icon} aria-hidden="true"/>}
            <i className="fas fa-pen tidy-item-artwork-edit-icon" aria-hidden="true"/>
          </button>
        ) : image && !failed ? (
          <button type="button" className="item-image tidy-item-artwork-button" aria-label={`Ver arte de ${name}`} onClick={open}><img src={image} alt={name} onError={() => setFailed(true)}/></button>
        ) : (
          <div className="item-image item-artwork-placeholder" role="img" aria-label={name}>
            {gameIcon ? <GameIcon name={gameIcon}/> : <i className={icon} aria-hidden="true" />}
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
      <dialog ref={dialog} className="tidy-portrait-popout" aria-labelledby={titleId} onClose={() => setViewing(false)}
        onCancel={e => { e.preventDefault(); e.stopPropagation(); close(); }}
        onKeyDown={e => { if(e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
        <div className="flexrow"><h2 id={titleId} className="flex1">{name}</h2><TooltipButton type="button" className="button button-borderless button-icon-only" aria-label="Fechar arte" title="Fechar arte" onClick={close}><i className="fas fa-times"/></TooltipButton></div>
        {viewing && image && (viewerFailed ? <p role="alert">Não foi possível carregar a arte.</p> : <img src={image} alt={name} onError={() => setViewerFailed(true)}/>)}
      </dialog>
      {spellMethod && spellMethod !== 'spell' && <div className={`spell-method-text spell-method method-${spellMethod === 'limited' ? 'innate' : spellMethod}`}>{spellMethod === 'pact' ? 'Magia de Pacto' : spellMethod === 'atwill' ? 'À vontade' : 'Usos limitados'}</div>}
      {rarity && (
        <div className="item-rarity-container">
          <div className={`item-rarity-text${rarityClass}`}>{itemRarityLabel(rarity)}</div>
        </div>
      )}
    </div>
  );
}
