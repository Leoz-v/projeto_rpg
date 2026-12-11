import { TidyTooltip } from '../tooltips/TooltipPortal';
/** Port of FieldToggle.svelte at f4e01c7daae07fd1c2fd3b0f3bcf578914a75835.
 * SVGs: Font Awesome Free 6.6.0, Copyright 2024 Fonticons, Inc., CC BY 4.0.
 * https://fontawesome.com/license/free
 */
export function FieldToggle({ checked, disabled, label, onChange }: { checked: boolean; disabled: boolean; label: string; onChange: () => void }) {
  return <TidyTooltip content={label} renderTrigger={trigger => <label {...trigger} className={`field-toggle${disabled ? ' disabled' : ''}`}>
  
  <svg aria-hidden="true"
    className="checked-icon"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 448 512"
    ><path
      d="M438.6 105.4c12.5 12.5 12.5 32.8 0 45.3l-256 256c-12.5 12.5-32.8 12.5-45.3 0l-128-128c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0L160 338.7 393.4 105.4c12.5-12.5 32.8-12.5 45.3 0z"
    /></svg
  >
  
  <svg aria-hidden="true"
    className="unchecked-icon"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 384 512"
    ><path
      d="M342.6 150.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L192 210.7 86.6 105.4c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L146.7 256 41.4 361.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L192 301.3 297.4 406.6c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L237.3 256 342.6 150.6z"
    /></svg
  >
  
  <svg aria-hidden="true" className="thumb" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"
    ><path
      d="M256 512A256 256 0 1 0 256 0a256 256 0 1 0 0 512z"
    /></svg
  >

    <input type="checkbox" className="toggle" checked={checked} disabled={disabled} aria-label={label} onChange={onChange} />
  </label>} />;
}
