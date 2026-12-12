import { useCallback, type ComponentPropsWithoutRef, type RefObject } from 'react';
import { TidyTooltip } from './TooltipPortal';

type Props = ComponentPropsWithoutRef<'button'> & { ref?: RefObject<HTMLButtonElement | null>; referenceText?: string; referenceName?: string };

/** Attach the existing Quadrone tooltip to the native button, without a layout wrapper.
 * An explicit title takes precedence over the accessible action label.
 * Disabled native controls retain a title as a best-effort hover fallback.
 */
export function TooltipButton({
  title, ref, referenceText, referenceName, onMouseEnter, onMouseLeave, onFocus, onBlur, ...props
}: Props) {
  const label = (title ?? props['aria-label'])?.trim();
  const onAnchorChange = useCallback((element: HTMLElement | null) => {
    if (ref) ref.current = element as HTMLButtonElement | null;
  }, [ref]);
  const reference = referenceText?.trim();
  const description = [title && props['aria-label'] && title !== props['aria-label'] ? title : undefined, reference].filter(Boolean).join('\n');
  const content = reference ? <section><h3>{referenceName ?? label}</h3><p style={{ whiteSpace: 'pre-line' }}>{reference}</p>{title && <p>{title}</p>}</section> : label;
  const menuOpen = props['aria-haspopup'] === 'menu' && props['aria-expanded'] === true;
  return <TidyTooltip content={content} disabled={menuOpen || (!label && !reference) || props.disabled} onAnchorChange={onAnchorChange}
    accessibleDescription={description || undefined}
    renderTrigger={trigger => <button {...props} {...trigger}
      title={props.disabled ? [label, reference].filter(Boolean).join('\n') || undefined : undefined}
      aria-describedby={[props['aria-describedby'], trigger['aria-describedby']].filter(Boolean).join(' ') || undefined}
      onMouseEnter={event => { onMouseEnter?.(event); trigger.onMouseEnter?.(event); }}
      onMouseLeave={event => { onMouseLeave?.(event); trigger.onMouseLeave?.(event); }}
      onFocus={event => { onFocus?.(event); trigger.onFocus?.(event); }}
      onBlur={event => { onBlur?.(event); trigger.onBlur?.(event); }}
    />}
  />;
}
