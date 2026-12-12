/** Geometria compartilhada entre os renderizadores, em frações do tamanho do token. */
export const TOKEN_MARKER_PLANE_SCALE = 1.56;

interface Stroke {
  color: number;
  width: number;
}

export type TokenMarkerPart =
  | ({ kind: 'circle'; x: number; y: number; radius: number; fill?: number } & Stroke)
  | ({ kind: 'line'; x: number; y: number; toX: number; toY: number } & Stroke);

const ink = 0x111821;

export const TOKEN_SELECTION_MARKER: readonly TokenMarkerPart[] = [
  { kind: 'circle', x: 0, y: 0, radius: 0.492, color: ink, width: 0.064 },
  { kind: 'circle', x: 0, y: 0, radius: 0.492, color: 0x8fdbff, width: 0.032 },
];

/** Um selo de mira ao lado do retrato, separado da barra de PV e dos rótulos. */
export function tokenTargetMarker(color: number): readonly TokenMarkerPart[] {
  const x = 0.61;
  const y = -0.175;
  return [
    { kind: 'circle', x, y, radius: 0.134, fill: ink, color: ink, width: 0.036 },
    { kind: 'circle', x, y, radius: 0.120, color, width: 0.022 },
    { kind: 'circle', x, y, radius: 0.042, color, width: 0.022 },
    { kind: 'line', x: x - 0.084, y, toX: x - 0.042, toY: y, color, width: 0.022 },
    { kind: 'line', x: x + 0.042, y, toX: x + 0.084, toY: y, color, width: 0.022 },
    { kind: 'line', x, y: y - 0.084, toX: x, toY: y - 0.042, color, width: 0.022 },
    { kind: 'line', x, y: y + 0.042, toX: x, toY: y + 0.084, color, width: 0.022 },
  ];
}
