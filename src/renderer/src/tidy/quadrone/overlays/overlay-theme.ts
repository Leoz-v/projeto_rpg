import { tidyThemeEngine, TidyThemeEngine } from '../theme/engine';
import { TIDY_CSS_VARIABLES } from '../theme/styles-provider';
import type { TidyTheme } from '../types';

const themeVariables = Object.values(TIDY_CSS_VARIABLES);
const documentColor = /^--t5e-color-(rarity|spellcasting)-/;

export function resolveOverlayTheme(anchor: HTMLElement | null, requested?: TidyTheme): TidyTheme {
  if (requested) return requested;
  return anchor?.closest('.tidy5e-sheet.themed')?.classList.contains('theme-light') ? 'theme-light' : 'theme-dark';
}

/** Move only instance color tokens across the portal boundary, not IDs, images, layout or Host styles. */
export function overlayThemeValues(style: Pick<CSSStyleDeclaration, 'length' | 'item' | 'getPropertyValue'>) {
  const properties = new Set<string>(themeVariables);
  for (let i = 0; i < style.length; i++) {
    const property = style.item(i);
    if (documentColor.test(property)) properties.add(property);
  }
  return new Map([...properties].flatMap(property => {
    const value = style.getPropertyValue(property).trim();
    return value ? [[property, value] as const] : [];
  }));
}

export function watchOverlayTheme(anchor: HTMLElement | null, portal: HTMLElement, requested?: TidyTheme) {
  const doc = portal.ownerDocument;
  const view = doc.defaultView;
  const source = anchor?.closest<HTMLElement>('.tidy5e-sheet.themed');
  if (!source || !view || source.ownerDocument !== doc) return () => {};
  let previous = new Map<string, string>();
  let mode = resolveOverlayTheme(anchor, requested);
  const sync = () => {
    const nextMode = resolveOverlayTheme(anchor, requested);
    if (nextMode !== mode) portal.classList.replace(mode, nextMode);
    mode = nextMode;
    const next = source.isConnected && source.classList.contains(mode)
      ? overlayThemeValues(view.getComputedStyle(source)) : new Map<string, string>();
    for (const property of previous.keys()) if (!next.has(property)) portal.style.removeProperty(property);
    for (const [property, value] of next) if (previous.get(property) !== value) portal.style.setProperty(property, value);
    previous = next;
  };
  sync();
  const observed = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(sync);
  observed?.observe(source, { attributes: true, attributeFilter: ['class', 'style', 'data-tidy-theme-scope'] });
  const sheetStyle = doc.getElementById(TidyThemeEngine.TAG_ID);
  if (sheetStyle) observed?.observe(sheetStyle, { subtree: true, childList: true, characterData: true });
  const unsubscribe = tidyThemeEngine.subscribe(sync);
  return () => {
    unsubscribe();
    observed?.disconnect();
    for (const property of previous.keys()) portal.style.removeProperty(property);
  };
}
