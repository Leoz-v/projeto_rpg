import { mediaImage } from './media';
import type { FaceEffect } from './face-art';

const palettes: Record<FaceEffect, string[]> = {
  confetti: ['#f4be6a', '#ff757d', '#b69bff', '#6ce8da', '#fff5d0'],
  sparkles: ['#ffe9a3', '#ffffff', '#ffe6ba'],
  vortex: ['#dfbaff', '#9965ff', '#99e4ff'],
  embers: ['#ff6317', '#ffb329', '#fff7b5'],
  frost: ['#cffaff', '#89d6ff', '#ffffff'],
  shatter: ['#dafffc', '#96aec7', '#e1efff'],
};

function sprite(bit: HTMLElement, path: string, extent: number) {
  void mediaImage('effects/' + path).then(image => {
    if (!bit.isConnected) return;
    bit.style.clipPath = 'none';
    bit.style.background = 'url("' + image.src + '") center / contain no-repeat';
    bit.style.mixBlendMode = 'screen';
    bit.style.width = bit.style.height = String(extent) + 'px';
  }).catch(() => { /* Keep the geometric fallback. */ });
}

/** Cosmetic only. No timers or animations participate in chat release. */
export function celebrate(stage: HTMLElement, origin: { x: number; y: number }, effect: FaceEffect) {
  const paper = effect === 'confetti';
  const colors = palettes[effect];
  const count = paper ? 36 : effect === 'sparkles' ? 17 : 24;
  const animations: Animation[] = [];
  const layer = document.createElement('div');
  layer.className = 'vtt-dice-burst';
  layer.setAttribute('aria-hidden', 'true');
  stage.append(layer);
  const size = Math.min(layer.clientWidth, layer.clientHeight) * 0.27;
  function particle(className: string) {
    const bit = document.createElement('i');
    bit.className = className;
    bit.style.left = String(origin.x * 100) + '%';
    bit.style.top = String(origin.y * 100) + '%';
    layer.append(bit);
    return bit;
  }
  function clear() {
    layer.remove();
    for (const animation of animations) animation.cancel();
  }
  try {
    if (effect === 'shatter' || effect === 'vortex' || effect === 'embers') {
      const center = particle('core');
      const vortex = effect === 'vortex';
      sprite(center, vortex ? 'particles/twirl_01.png' : effect === 'embers'
        ? 'textures/dsn/glow_point_red_gold.webp' : 'textures/dsn/glassimpact_color.webp', size * 1.8);
      if (vortex) center.style.filter = 'drop-shadow(0 0 8px #994dff)';
      animations.push(center.animate([
        { transform: 'scale(.1)', opacity: 0 },
        { transform: vortex ? 'rotate(80deg) scale(1)' : 'scale(1)', opacity: 0.9, offset: 0.12 },
        { transform: vortex ? 'rotate(490deg) scale(.05)' : 'scale(1.16)', opacity: 0 },
      ], { duration: 780, fill: 'both' }));
    }
    for (let i = 0; i < count; i++) {
      const bit = particle(effect === 'sparkles' ? 'spark' : effect);
      bit.style.background = colors[i % colors.length] ?? '#fff';
      if (effect === 'sparkles') {
        sprite(bit, i % 3 === 0 ? 'textures/dsn/magic01.webp'
          : i % 3 === 1 ? 'textures/dsn/sparks_core.webp' : 'particles/star_04.png', i % 3 === 0 ? 56 : 30);
      } else if (effect === 'embers' && i % 6 === 0) sprite(bit, 'particles/smoke_03.png', 38);
      else if (effect === 'frost' && i % 4 === 0) sprite(bit, 'particles/star_07.png', 29);
      const angle = i * 2.39996;
      const distance = size * (0.45 + (i * 17 % 29) / 40);
      const dx = Math.cos(angle) * distance;
      const dy = paper ? -distance * (1.4 + Math.sin(angle) * 0.45) : Math.sin(angle) * distance;
      const frames = Array.from({ length: 13 }, (_, step) => {
        const t = step / 12;
        const progress = 1 - (1 - t) ** 2;
        let x = dx * progress;
        let y = dy * progress;
        let rotation = i * 32 + 80 * t;
        let scale = 1.3 * Math.sin(Math.PI * t);
        if (paper) {
          y += size * 1.65 * t * t;
          rotation += 430 * t;
          scale = 0.9;
        } else if (effect === 'vortex') {
          const radius = distance * (1 - t);
          x = radius * Math.cos(angle + t * 8);
          y = radius * Math.sin(angle + t * 8);
        } else if (effect === 'embers') {
          x = dx * 0.55 * progress + 6 * Math.sin(9 * t + angle);
          y = -distance * 1.55 * t;
        } else if (effect === 'frost') {
          rotation = angle * 180 / Math.PI + 90;
          scale = Math.min(1, t * 7) * 1.5;
        } else if (effect === 'shatter') {
          y += size * t * t;
          rotation += 350 * t;
          scale = 1.3 - t;
        }
        return {
          transform: `translate(${x}px,${y}px) rotate(${rotation}deg) scale(${scale}) scaleX(${paper ? Math.cos(12 * t) : 1})`,
          opacity: Math.min(1, 5 * (1 - t)),
        };
      });
      animations.push(bit.animate(frames, { duration: effect === 'sparkles' ? 540 : 770, delay: (i % 6) * 16, fill: 'both' }));
    }
    void Promise.allSettled(animations.map(animation => animation.finished)).then(() => { layer.remove(); });
  } catch { clear(); }
  return clear;
}
