import type { ReactNode } from 'react';
/** Direct port of FiligreeCard.svelte at f4e01c7daae07fd1c2fd3b0f3bcf578914a75835. */
const svgPaths = {
    corner: "M 3 21.7 C 5.383 14.227 9.646 7.066 18.1 3.2 L 12.2 3.2 L 3 12.8 Z M 6.9 15.7 C 5.088 19.235 3.776 23.004 3 26.9 L 2.999 30 L 0 30 L 0 11.5 L 11 0 L 25 0 L 25 3.1 L 22.4 3.1 C 16.737 4.586 11.822 8.112 8.6 13 L 8.6 30 L 6.9 30 Z",
    block: "M 0 0 L 10 0 L 10 3.1 L 0 3.1 L 0 0 Z",
    inline: "M 0 10 L 0 0 L 2.99 0 L 2.989 10 L 0 10 Z M 6.9 10 L 6.9 0 L 8.6 0 L 8.6 10 L 6.9 10 Z"
  };
export function FiligreeCard({ className, children }: { className: string; children: ReactNode }) {
  return (
<div className={`filigree-card ${className}`}>
  <div className="backdrop" />
  
  
  <svg aria-hidden="true" className="filigree corner top left" viewBox="0 0 25 30" preserveAspectRatio="none">
    <path d={svgPaths.corner} />
  </svg>
  <svg aria-hidden="true" className="filigree corner top right" viewBox="0 0 25 30" preserveAspectRatio="none">
    <path d={svgPaths.corner} />
  </svg>
  <svg aria-hidden="true" className="filigree corner bottom left" viewBox="0 0 25 30" preserveAspectRatio="none">
    <path d={svgPaths.corner} />
  </svg>
  <svg aria-hidden="true" className="filigree corner bottom right" viewBox="0 0 25 30" preserveAspectRatio="none">
    <path d={svgPaths.corner} />
  </svg>
  
  
  <svg aria-hidden="true" className="filigree block top" viewBox="0 0 10 30" preserveAspectRatio="none">
    <path d={svgPaths.block} />
  </svg>
  <svg aria-hidden="true" className="filigree block bottom" viewBox="0 0 10 30" preserveAspectRatio="none">
    <path d={svgPaths.block} />
  </svg>
  
  
  <svg aria-hidden="true" className="filigree inline left" viewBox="0 0 25 10" preserveAspectRatio="none">
    <path d={svgPaths.inline} />
  </svg>
  <svg aria-hidden="true" className="filigree inline right" viewBox="0 0 25 10" preserveAspectRatio="none">
    <path d={svgPaths.inline} />
  </svg>
  
  
  {children}
</div>
  );
}
