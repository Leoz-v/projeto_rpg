import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { TidyTooltip, type TidyTooltipProps } from './TooltipPortal';

interface Props {
  enabled: boolean;
  theme: TidyTooltipProps['theme'];
  name: string;
  text?: string;
  buttonProps: Pick<ComponentPropsWithoutRef<'button'>, 'type' | 'title' | 'className' | 'onClick' | 'aria-label'>;
  children: ReactNode;
}

/** Standalone reference content is text from the current Host projection, not a Foundry UUID. */
export function FavoriteReference({ enabled, theme, name, text, buttonProps, children }: Props) {
  const description = text?.trim();
  // Keep the button mounted when the preference or description changes, so keyboard focus is retained.
  const disabled = !enabled || !description;
  return <TidyTooltip disabled={disabled} theme={theme} accessibleDescription={description}
    content={disabled ? null : <section>
      <h3>{name}</h3>
      <p style={{ whiteSpace: 'pre-line' }}>{description}</p>
    </section>}
    renderTrigger={trigger => <button {...buttonProps} {...trigger}
      title={disabled ? buttonProps.title : undefined}>{children}</button>}
  />;
}
