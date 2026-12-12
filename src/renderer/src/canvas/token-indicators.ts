/** Marcas em coordenadas centradas no token, em frações do seu tamanho.
 * A seleção emoldura os cantos; a mira aponta para dentro pelas laterais,
 * sem tapar retrato, condições ou PV. As mesmas silhuetas servem em 2D e 3D.
 */
export const TOKEN_SELECTION_COLOR = 0xffd166;
export const TOKEN_MARKER_OUTLINE = 0x101115;
export const TOKEN_MARKER_STROKE = 0.024;

function reflect(points: readonly number[], flipX: number, flipY: number): number[] {
  return points.map((point, index) => point * (index % 2 === 0 ? flipX : flipY));
}

const corner = [0.37, 0.37, 0.19, 0.37, 0.19, 0.312, 0.312, 0.312, 0.312, 0.19, 0.37, 0.19];
const chevron = [0.46, 0, 0.63, -0.13, 0.63, -0.058, 0.555, 0, 0.63, 0.058, 0.63, 0.13];

export const TOKEN_SELECTION_SHAPE = [
  corner, reflect(corner, -1, 1), reflect(corner, -1, -1), reflect(corner, 1, -1),
];
export const TOKEN_TARGET_SHAPE = [chevron, reflect(chevron, -1, 1)];
