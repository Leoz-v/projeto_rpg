import type { VisualEffectIconId } from './active-effects-model';

/**
 * Ícones SVG vetoriais para o painel de efeitos ativos (sem dependência de
 * assets externos ou fontes de ícones).
 */
export function ActiveEffectIcon({ icon, color }: { icon: VisualEffectIconId; color: string }) {
  const props = {
    viewBox: '0 0 24 24',
    width: 26,
    height: 26,
    fill: 'none',
    stroke: color,
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };

  switch (icon) {
    case 'concentration':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="3.5" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
        </svg>
      );
    case 'spell':
      return (
        <svg {...props}>
          <path d="M12 2l2.2 6.2L20 10l-5.8 2.2L12 18.5l-2.2-6.3L4 10l5.8-1.8L12 2z" />
          <path d="M18.5 17l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1z" />
        </svg>
      );
    case 'feature':
      return (
        <svg {...props}>
          <polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.7 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2" />
        </svg>
      );
    case 'adjustment':
      return (
        <svg {...props}>
          <path d="M12 3l7 4v5c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V7l7-4z" />
          <path d="M12 8v8M8 12h8" />
        </svg>
      );
    case 'resistance':
      return (
        <svg {...props}>
          <path d="M12 3l7 4v5c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V7l7-4z" />
          <path d="M9 12l2 2 4-4" />
        </svg>
      );
    case 'timed':
      return (
        <svg {...props}>
          <path d="M6 3h12M6 21h12M8 3v4l4 5-4 5v4M16 3v4l-4 5 4 5v4" />
        </svg>
      );
    case 'exhaustion':
      return (
        <svg {...props}>
          <path d="M12 3v10" />
          <path d="M8 9l4 4 4-4" />
          <path d="M5 17h14M7 21h10" />
        </svg>
      );
    case 'blinded':
      return (
        <svg {...props}>
          <path d="M3 3l18 18" />
          <path d="M10.6 10.6a2 2 0 002.8 2.8" />
          <path d="M9.9 5.1A10.4 10.4 0 0112 5c5 0 9 3.5 10 7a11.3 11.3 0 01-2.6 4.1" />
          <path d="M6.6 6.6A11.4 11.4 0 002 12c1 3.5 5 7 10 7 1.4 0 2.7-.3 3.9-.8" />
        </svg>
      );
    case 'charmed':
      return (
        <svg {...props}>
          <path d="M12 20.5s-7.5-4.8-7.5-10A4.5 4.5 0 0112 7.2a4.5 4.5 0 017.5 3.3c0 5.2-7.5 10-7.5 10z" />
        </svg>
      );
    case 'deafened':
      return (
        <svg {...props}>
          <path d="M3 3l18 18" />
          <path d="M6 9a6 6 0 0110.2-4.2A6 6 0 0118 9c0 2.5-1.5 3.5-2.5 5-.5.8-.7 1.6-.7 2.5" />
          <path d="M10 15a2 2 0 004 0" />
        </svg>
      );
    case 'frightened':
      return (
        <svg {...props}>
          <path d="M12 3L2.8 19h18.4L12 3z" />
          <path d="M12 9v4M12 16.5h.01" />
        </svg>
      );
    case 'grappled':
      return (
        <svg {...props}>
          <path d="M7 11V7a1.5 1.5 0 013 0v4M10 10V5.5a1.5 1.5 0 013 0V10M13 10V6.5a1.5 1.5 0 013 0V11M16 11V8.5a1.5 1.5 0 013 0V14a6 6 0 01-6 6h-2a6 6 0 01-5.5-3.6L4.2 13a1.5 1.5 0 012.6-1.4L7 12" />
        </svg>
      );
    case 'incapacitated':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M5.6 5.6l12.8 12.8" />
        </svg>
      );
    case 'invisible':
      return (
        <svg {...props}>
          <path d="M12 4a6 6 0 016 6v9l-2-1.5L14 19l-2-1.5L10 19l-2-1.5L6 19v-9a6 6 0 016-6z" strokeDasharray="3 2.5" />
          <circle cx="10" cy="10" r="1" />
          <circle cx="14" cy="10" r="1" />
        </svg>
      );
    case 'paralyzed':
      return (
        <svg {...props}>
          <path d="M13 2L4 14h7l-1 8 10-12h-7l0-8z" />
        </svg>
      );
    case 'petrified':
      return (
        <svg {...props}>
          <polygon points="12 2 20 7 18 19 6 19 4 7 12 2" />
          <path d="M12 2v17M4 7l8 4 8-4" />
        </svg>
      );
    case 'poisoned':
      return (
        <svg {...props}>
          <path d="M9 3h6M10 3v5l-5 9a2 2 0 001.7 3h10.6a2 2 0 001.7-3l-5-9V3" />
          <path d="M8.5 14h7" />
        </svg>
      );
    case 'prone':
      return (
        <svg {...props}>
          <circle cx="7" cy="14" r="2" />
          <path d="M9 15l5-1 5 2" />
          <path d="M3 19h18" />
        </svg>
      );
    case 'restrained':
      return (
        <svg {...props}>
          <rect x="4" y="8" width="7" height="8" rx="3" />
          <rect x="13" y="8" width="7" height="8" rx="3" />
          <path d="M9 12h6" />
        </svg>
      );
    case 'stunned':
      return (
        <svg {...props}>
          <path d="M12 12a2 2 0 102-2 4 4 0 00-4 4 6 6 0 006 6 8 8 0 008-8" />
          <path d="M12 12a2 2 0 11-2 2 4 4 0 014-4 6 6 0 01-6-6" />
        </svg>
      );
    case 'unconscious':
      return (
        <svg {...props}>
          <path d="M5 7h5l-5 6h5" />
          <path d="M13 11h6l-6 7h6" />
        </svg>
      );
  }
}
