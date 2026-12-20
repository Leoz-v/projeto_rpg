import { mediaImage } from './media';
import type { FaceEffect } from './face-art';

const palettes: Record<FaceEffect, string[]> = {
  confetti: ['#f4be6a', '#ff757d', '#b69bff', '#6ce8da', '#fff5d0'],
  sparkles: ['#ffe9a3', '#ffffff', '#ffe6ba'],
  vortex: ['#dfbaff', '#9965ff', '#99e4ff'],
  embers: ['#ff6317', '#ffb329', '#fff7b5'],
  frost: ['#cffaff', '#89d6ff', '#ffffff'],
  shatter: ['#dafffc', '#96aec7', '#e1efff'],
  lightning: ['#f0ffff', '#9ddaff', '#c7bcff'],
  radiance: ['#ffdc6a', '#fffac9', '#ffffff'],
  darkness: ['#4e2390', '#170c32', '#9269dc'],
  helix: ['#74ffe8', '#ff94cd'],
};

function sprite(bit: HTMLElement, path: string, extent: number) {
  void mediaImage('effects/' + path).then(image => {
    if (!bit.isConnected) return;
    bit.style.clipPath = 'none';
    bit.style.background = 'url("' + image.src + '") center / contain no-repeat';
    bit.style.mixBlendMode = bit.classList.contains('darkness') ? 'normal' : 'screen';
    bit.style.width = bit.style.height = String(extent) + 'px';
  }).catch(() => { /* Keep the geometric fallback. */ });
}

function discharge(root: HTMLElement, size: number, animations: Animation[]) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-110 -110 220 220');
  svg.style.width = svg.style.height = String(size * 2.65) + 'px';
  root.append(svg);
  for (let i = 0; i < 7; i++) {
    const path = document.createElementNS(ns, 'path');
    const length = 68 + (i * 17 % 32);
    const fork = i % 2 ? -1 : 1;
    path.setAttribute('d', `M 12 0 L 32 ${fork * 8} 38 ${-fork * 4} 53 4 58 -5 ${length} ${fork * 9} M 53 4 l 8 14 12 -2 7 11`);
    path.setAttribute('transform', 'rotate(' + String(i * 51 + 12) + ')');
    path.setAttribute('pathLength', '1');
    path.setAttribute('stroke-dasharray', '1');
    svg.append(path);
    animations.push(path.animate([
      { strokeDashoffset: '1', opacity: 0 },
      { strokeDashoffset: '0', opacity: 1, offset: 0.22 },
      { strokeDashoffset: '0', opacity: 0.8, offset: 0.42 },
      { strokeDashoffset: '-1', opacity: 0 },
    ], { duration: 540, delay: (i % 3) * 64, fill: 'both' }));
  }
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
    if (effect === 'lightning') discharge(particle('bolts'), size, animations);
    if (effect === 'radiance' || effect === 'darkness') {
      const dark = effect === 'darkness';
      const halo = particle(dark ? 'eclipse' : 'halo');
      halo.style.width = halo.style.height = String(size * 1.7) + 'px';
      animations.push(halo.animate([
        { transform: dark ? 'scale(1.25)' : 'scale(.18)', opacity: 0 },
        { opacity: 0.94, offset: 0.25 },
        { transform: dark ? 'scale(.12)' : 'scale(1.36)', opacity: 0 },
      ], { duration: 800, easing: 'ease-out', fill: 'both' }));
    }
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
      else if (effect === 'radiance' && i % 3 === 0) sprite(bit, 'particles/light_02.png', size * 0.45);
      else if (effect === 'darkness') {
        sprite(bit, i % 2 ? 'particles/smoke_06.png' : 'particles/smoke_02.png', size * 0.66);
        bit.style.filter = 'brightness(.25) drop-shadow(0 0 4px #621d91)';
      } else if (effect === 'helix') {
        bit.style.boxShadow = '0 0 8px 2px ' + bit.style.backgroundColor;
      }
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
        } else if (effect === 'lightning') {
          rotation = angle * 180 / Math.PI + 90;
          scale = 1.4 * (1 - t);
        } else if (effect === 'radiance') {
          const ray = i * Math.PI / 12;
          x = Math.cos(ray) * distance * progress;
          y = Math.sin(ray) * distance * progress;
          rotation = i * 15 + 90;
        } else if (effect === 'darkness') {
          const radius = distance * (1 - progress);
          x = Math.cos(angle + t * 1.7) * radius;
          y = Math.sin(angle + t * 1.7) * radius;
          rotation = i * 37 - 90 * t;
        } else if (effect === 'helix') {
          const tail = Math.floor(i / 2) / 12;
          const phase = t * 8 + (i % 2) * Math.PI - tail * 2.8;
          const radius = size * (0.18 + t * 0.87) * (1 - tail * 0.45);
          x = radius * Math.cos(phase);
          y = radius * Math.sin(phase);
          scale *= 1.4 - tail;
        }
        return {
          transform: `translate(${x}px,${y}px) rotate(${rotation}deg) scale(${scale}) scaleX(${paper ? Math.cos(12 * t) : 1})`,
          opacity: Math.min(1, 5 * (1 - t)),
        };
      });
      animations.push(bit.animate(frames, { duration: effect === 'sparkles' ? 540 : 770,
        delay: effect === 'helix' ? 0 : (i % 6) * 16, fill: 'both' }));
    }
    void Promise.allSettled(animations.map(animation => animation.finished)).then(() => { layer.remove(); });
  } catch { clear(); }
  return clear;
}
