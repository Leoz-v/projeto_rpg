/** Onde fica o cartão do passo em relação ao elemento destacado (nota 0312). */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface Size {
  width: number;
  height: number;
}

const GAP = 16;
const EDGE = 12;

const clamp = (value: number, max: number): number => Math.max(EDGE, Math.min(value, max));

/** Ao lado, abaixo ou acima, onde couber; num alvo que ocupa a tela, no centro dele. */
export function placeCard(target: Box | null, card: Size, view: Size): { left: number; top: number } {
  const area = target ?? { left: 0, top: 0, ...view };
  const maxLeft = view.width - card.width - EDGE;
  const maxTop = view.height - card.height - EDGE;
  const right = area.left + area.width;
  const bottom = area.top + area.height;
  const centerLeft = clamp(area.left + (area.width - card.width) / 2, maxLeft);
  const centerTop = clamp(area.top + (area.height - card.height) / 2, maxTop);
  if (target) {
    if (bottom + GAP <= maxTop) return { left: centerLeft, top: bottom + GAP };
    if (right + GAP <= maxLeft) return { left: right + GAP, top: centerTop };
    if (area.left - GAP - card.width >= EDGE) return { left: area.left - GAP - card.width, top: centerTop };
    if (area.top - GAP - card.height >= EDGE) return { left: centerLeft, top: area.top - GAP - card.height };
  }
  return { left: centerLeft, top: centerTop };
}

/** A parte do elemento que aparece: dentro da janela e, num painel com rolagem, dentro dele. */
export function visibleBox(box: Box, clips: readonly Box[]): Box {
  let { left, top } = box;
  let right = left + box.width;
  let bottom = top + box.height;
  for (const clip of clips) {
    left = Math.max(left, clip.left);
    top = Math.max(top, clip.top);
    right = Math.min(right, clip.left + clip.width);
    bottom = Math.min(bottom, clip.top + clip.height);
  }
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}
