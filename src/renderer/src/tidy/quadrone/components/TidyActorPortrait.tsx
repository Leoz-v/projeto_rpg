import { TidyTooltip } from '../tooltips/TooltipPortal';
import { TooltipButton } from '../tooltips/TooltipButton';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type KeyboardEvent } from 'react';
import type { PortraitShape } from '../types';
import { TidyThemeEngine } from '../theme/engine';

const shapeOptions: Record<PortraitShape, { label: string; icon: string }> = {
  round: { label: 'Redondo', icon: 'fa-circle-user' },
  transparent: { label: 'Transparente', icon: 'fa-user' },
  square: { label: 'Quadrado', icon: 'fa-square-user' },
  full: { label: 'Completo', icon: 'fa-image-portrait' },
  token: { label: 'Token', icon: 'fa-circle' },
};

interface Props {
  src: string | null;
  name: string;
  shape: PortraitShape;
  /** Use explicit media metadata for opaque asset URLs when supplied by the host. */
  isVideo?: boolean;
  dead?: boolean;
  showDeathSaves?: boolean;
  editLabel?: string;
  removeLabel?: string;
  onEdit?: () => void;
  onRemove?: () => void;
  onShapeChange?: (shape: PortraitShape) => void;
  placeholderIcon?: string;
  children?: ReactNode;
}

function videoSource(src: string | null): boolean {
  return src !== null && (/^data:video\//i.test(src) || /\.(webm|mp4|m4v|ogv|ogg)(?:[?#]|$)/i.test(src));
}

/** React counterpart of Quadrone ActorPortrait.svelte. Foundry's ImagePopout
 * is replaced by a native dialog; the host remains responsible for media assets.
 */
export function TidyActorPortrait({
  src, name, shape, isVideo = videoSource(src), dead = false, showDeathSaves = false,
  onEdit, onRemove, onShapeChange, editLabel = 'Escolher retrato', removeLabel = 'Remover retrato', placeholderIcon = 'fas fa-user-shield', children,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const onMediaAnchor = useCallback((element: HTMLElement | null) => {
    video.current = element?.tagName === 'VIDEO' ? element as HTMLVideoElement : null;
  }, []);
  const titleId = useId();
  const [viewing, setViewing] = useState(false);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [viewerFailed, setViewerFailed] = useState(false);
  const hasMedia = src !== null && src !== failedSrc;
  const interactive = onEdit !== undefined || hasMedia;
  const action = onEdit ? 'editImage' : hasMedia ? 'showArtwork' : undefined;
  const actionLabel = onEdit ? editLabel : `Ver arte de ${name}`;

  useEffect(() => {
    const element = video.current;
    if (!element || !isVideo) return;
    if (dead) element.pause();
    else if (src !== failedSrc) void element.play().catch(() => { /* Browser may restrict autoplay. */ });
  }, [dead, isVideo, src, failedSrc]);

  const closeViewer = () => {
    dialog.current?.close();
    setViewing(false);
  };

  useEffect(() => {
    // A changed asset must not leave stale artwork open.
    dialog.current?.close();
    setViewing(false);
    setFailedSrc(null);
  }, [src, isVideo]);

  const activate = () => {
    if (onEdit) {
      onEdit();
      return;
    }
    if (!hasMedia || !dialog.current || dialog.current.open) return;
    setViewerFailed(false);
    dialog.current.showModal();
    setViewing(true);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    activate();
  };
  const mediaClass = `pointer${dead ? ' dead' : ''}`;
  const interaction = interactive ? {
    role: 'button' as const, tabIndex: 0, 'aria-label': actionLabel,
    'data-action': action, onClick: activate, onKeyDown,
  } : {};

  return (
    <>
      <div className={['actor-image', shape, showDeathSaves && 'death-saves-open', dead && 'dead',
        isVideo && shape !== 'transparent' && 'transparent'].filter(Boolean).join(' ')}
        style={{ position: 'relative' }}>
        <TidyTooltip disabled={!interactive} content={actionLabel} onAnchorChange={onMediaAnchor} renderTrigger={trigger => hasMedia && src !== null ? isVideo ? (
          <video {...trigger} src={src} autoPlay={!dead} loop muted playsInline disablePictureInPicture
            className={mediaClass} {...interaction} onError={() => setFailedSrc(src)}
            onLoadedData={(e) => { if (dead) e.currentTarget.pause(); }}>
            {name}
          </video>
        ) : (
          <img {...trigger} src={src} alt={name} className={mediaClass} {...interaction}
            onError={() => setFailedSrc(src)} />
        ) : (
          <div {...trigger} className={`portrait-placeholder${interactive ? ' pointer' : ''}`} {...interaction}>
            <i className={placeholderIcon} aria-hidden="true" />
          </div>
        )} />
        {dead && <div className="dead-overlay" />}
      </div>

      {children}

      {onShapeChange && (
        <div className={onRemove && src ? "portrait-shape-config has-removal" : "portrait-shape-config"}>
          <TooltipButton type="button" className="button button-borderless button-icon-only button-config"
            title={`Formato do retrato: ${shapeOptions[shape].label}`}
            aria-label={`Formato do retrato: ${shapeOptions[shape].label}`}>
            <i className="fas fa-gear" />
          </TooltipButton>
          <div className="portrait-shape-options" role="group" aria-label="Formato do retrato">
            {TidyThemeEngine.getActorPortraitShapes().map((option) => (
              <TooltipButton key={option} type="button"
                className={`button button-borderless button-icon-only button-config${option === shape ? ' active' : ''}`}
                aria-pressed={option === shape} aria-label={shapeOptions[option].label}
                title={shapeOptions[option].label} onClick={() => onShapeChange(option)}>
                <i className={`fas ${shapeOptions[option].icon}`} />
              </TooltipButton>
            ))}
            {onRemove && src && (
              <TooltipButton type="button" className="button button-borderless button-icon-only button-config"
                aria-label={removeLabel} title={removeLabel} onClick={onRemove}>
                <i className="fas fa-trash" />
              </TooltipButton>
            )}
          </div>
        </div>
      )}

      <dialog ref={dialog} className="tidy-portrait-popout" aria-labelledby={titleId}
        onClose={() => setViewing(false)}
        onCancel={(e) => { e.preventDefault(); e.stopPropagation(); closeViewer(); }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeViewer();
          }
        }}>
        <div className="flexrow">
          <h2 id={titleId} className="flex1">{name}</h2>
          <TooltipButton type="button" className="button button-borderless button-icon-only"
            aria-label="Fechar arte" title="Fechar arte" onClick={closeViewer}>
            <i className="fas fa-times" />
          </TooltipButton>
        </div>
        {viewing && src && (viewerFailed ? (
          <p role="alert">Não foi possível carregar a arte.</p>
        ) : isVideo ? (
          <video src={src} controls autoPlay={!dead} loop muted playsInline
            disablePictureInPicture onError={() => setViewerFailed(true)} />
        ) : (
          <img src={src} alt={name} onError={() => setViewerFailed(true)} />
        ))}
      </dialog>
    </>
  );
}
