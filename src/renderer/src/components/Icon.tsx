// Desenhos em uma grade comum de 24 unidades. O nome acessível pertence ao controle.
const paths = {
  'dice-d20': 'M12 1 22 6.5v11L12 23 2 17.5v-11Z M2 6.5h20L12 23Z M2 17.5h20L12 1Z',
  'address-book': 'M5 2h13a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H5Z M3 7h4m-4 5h4m-4 5h4 M13 6a2.6 2.6 0 1 0 .01 5.2A2.6 2.6 0 0 0 13 6 M9 17a4 4 0 0 1 8 0',
  map: 'M2 5 9 2l6 3 7-3v17l-7 3-6-3-7 3ZM9 2v17M15 5v17',
  'chess-pawn': 'M7 20v-2l2-6H7V9h2a4 4 0 1 1 6 0h2v3h-2l2 6v2M5 22v-2h14v2ZM9 12h6',
  'shield-halved': 'M12 2 3 5v6q0 6 9 11 9-5 9-11V5ZM12 2v20M12 8l6-2m-6 7 6-2',
  compass: 'M12 2a10 10 0 1 0 .01 20A10 10 0 0 0 12 2M6.5 17.5l3-8 8-3-3 8ZM9.5 9.5l5 5',
  'book-open': 'M12 6Q7 3 2 4v15q5-1 10 2 5-3 10-2V4Q17 3 12 6v15M5 8l4 1m-4 3 4 1m6-4 4-1m-4 5 4-1',
  users: 'M9 4a4 4 0 1 0 .01 8A4 4 0 0 0 9 4M2 20a7 6 0 0 1 14 0M16 4a4 4 0 0 1 0 8m1 2q5 1 5 6',
  comments: 'M20 4H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2v4l6-4h8a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2ZM7 9h10M7 13h6',
  'arrow-right-from-bracket': 'M11 3H4v18h7M9 12h13m-5-5 5 5-5 5',
  'arrow-right': 'M3 12h18m-7-7 7 7-7 7',
  'angles-left': 'm12 6-6 6 6 6m6-12-6 6 6 6',
  'window-restore': 'M3 8h14v13H3ZM7 5V3h15v14h-2M3 12h14',
  'window-maximize': 'M3 4h18v16H3ZM3 8h18',
  fullscreen: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  'exit-fullscreen': 'M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6',
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
  play: 'M7 4v16l13-8Z',
  pause: 'M8 4v16M16 4v16',
  sparkles: 'M10 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM19 2v5m-2.5-2.5h5M19 17v5m-2.5-2.5h5',
  fit: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6M8 8h8v8H8Z',
  area: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M12 2v20M2 12h20M6 6l12 12M6 18 18 6',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1',
  check: 'm4 12 5 5L20 6',
  xmark: 'm5 5 14 14M5 19 19 5',
  'map-pin': 'M12 22S4 14 4 10a8 8 0 0 1 16 0c0 4-8 12-8 12ZM12 7a3 3 0 1 0 .01 6A3 3 0 0 0 12 7',
  'paper-plane': 'M2 10 22 2l-7 20-4-9ZM11 13 22 2',
  lock: 'M4 10h16v12H4ZM7 10V7a5 5 0 0 1 10 0v3m-5 5v2',
  crosshairs: 'M12 4a8 8 0 1 0 .01 16A8 8 0 0 0 12 4M12 1v6m0 10v6M1 12h6m10 0h6M12 12h.1',
  ruler: 'M2 16 16 2l6 6L8 22Zm4-4 3 3m1-7 2 2m2-6 3 3',
  'light-markers': 'M9 16q0-2-2-4a6 6 0 1 1 10 0q-2 2-2 4ZM9 19h6M12 1V0M2 6l2 1m16 0 2-1M3 18l3-2m12 0 3 2',
  'light-markers-off': 'M9 16q0-2-2-4a6 6 0 1 1 10 0q-2 2-2 4ZM9 19h6M3 3l18 18',
  lightbulb: 'M9 17q0-2-2-4a7 7 0 1 1 10 0q-2 2-2 4ZM9 20h6m-5 2h4',
  'door-open': 'M2 20h20M5 20V4h14v16M5 4l10-2v20L5 20m7-8v1',
  cloud: 'M3 14a4 4 0 0 1 2-7 7 7 0 0 1 13 1 4 4 0 0 1 3 6M4 17h13m-9 4h12',
  cubes: 'M12 2 21 7v10l-9 5-9-5V7ZM3 7l9 5 9-5m-9 5v10',
  'trash-can': 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15m-9 4v7m4-7v7',
  copy: 'M8 8h13v13H8ZM4 16H3V3h13v1',
  crown: 'M2 6l6 5 4-8 4 8 6-5-3 11H5Zm3 14h14',
  'hat-wizard': 'm5 16 6-13h8l-4 4 4 9M2 19q10-6 20 0-10 5-20 0ZM10 12h6',
  help: 'M12 2a10 10 0 1 0 .01 20A10 10 0 0 0 12 2M9 9.5a3 3 0 1 1 4.5 2.6Q12 13 12 14.5M12 17.5v.1',
  gear: 'M4 6h4l2-4h4l2 4h4l2 4-2 2 2 3-2 4h-5l-1 3h-4l-1-3H4l-2-4 2-3-2-2ZM12 8a4 4 0 1 0 .01 8A4 4 0 0 0 12 8',
  'feather-pointed': 'M3 21 16 8M6 18v-6l8-8a5 5 0 0 1 7 7l-4 4h-4l1 2-2 1Z',
  grid: 'M3 3h18v18H3ZM9 3v18M15 3v18M3 9h18M3 15h18',
  'camera-orthographic': 'M3 8 10 3h11v11l-7 7H3ZM3 8h11v13M14 8l7-5',
  'camera-top': 'M3 3h18v18H3ZM8 8h8v8H8ZM12 1v4m0 14v4M1 12h4m14 0h4',
  'target-clear': 'M12 4a8 8 0 1 0 8 8M12 1v6M1 12h6m5 5v6M16 4l6 6m-6 0 6-6',
  'map-edit': 'M2 5 9 2l6 3 7-3v5M2 5v17l7-3 6 3 7-3v-5M9 2v17M15 5v3m-2 9 2-5 5-5 3 3-5 5-5 2Z',
  'grip-vertical': 'M9 5v.5m6-.5v.5M9 12v.5m6-.5v.5M9 19v.5m6-.5v.5',
} as const;

export function Icon({ name, className = '' }: { name: keyof typeof paths; className?: string }) {
  return (
    <svg aria-hidden="true" className={`line-icon ${className}`} viewBox="0 0 24 24" width="1em" height="1em"
      fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
