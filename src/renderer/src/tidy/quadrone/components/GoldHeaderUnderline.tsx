/** Direct React port of GoldHeaderUnderline.svelte at upstream f4e01c7daae07fd1c2fd3b0f3bcf578914a75835.
 * The original SVG geometry is styled by sheets/components/filigrees.css.
 */
export function GoldHeaderUnderline() {
  return (
    <div role="presentation" className="gold-header-underline" aria-hidden="true">
      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="9" viewBox="0 0 14 9" fill="none">
        <path d="M0.5 4.42259V7.42259C0.5 7.42259 6 4.42297 14 4.42259C22 4.42221 0.5 4.42259 0.5 4.42259Z" stroke="var(--line-color)" />
      </svg>
      <svg className="middle" xmlns="http://www.w3.org/2000/svg" height="9" viewBox="0 0 1 9" fill="none" preserveAspectRatio="none">
        <path d="M0 4.42259H1" stroke="var(--line-color)" />
      </svg>
      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="9" viewBox="0 0 14 9" fill="none">
        <path d="M 0.00338251,4.42259 H 13.5 V 1.42242 C 8.5,3.03931 5.2033825,4.42259 0.00338251,4.42259 Z" stroke="var(--line-color)" />
      </svg>
    </div>
  );
}
