import { useId, type ComponentPropsWithoutRef } from 'react';
import { TooltipButton } from '../tooltips/TooltipButton';
import { useTidyContextMenu } from './FloatingContextMenu';

type MenuButtonProps = Omit<ComponentPropsWithoutRef<'button'>, 'type' | 'id' | 'aria-haspopup' | 'aria-controls' | 'aria-expanded'> & {
  tooltip?: boolean;
};

/** Share the portal's expanded state without adding a wrapper to the sheet. */
export function TidyMenuButton({ tooltip, ...props }: MenuButtonProps) {
  const id = useId();
  const { menuId, buttonId } = useTidyContextMenu();
  const expanded = buttonId === id;
  const Button = tooltip ? TooltipButton : 'button';
  return <Button {...props} type="button" id={id} aria-haspopup={menuId ? 'menu' : undefined}
    aria-expanded={menuId ? expanded : undefined} aria-controls={expanded ? menuId : undefined} />;
}
