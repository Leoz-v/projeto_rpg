import type { EffectLayer, EffectMatter, MapEffect } from '../../../../shared/map-effect';
import type { StageScene } from '../../canvas/effect-presets';

export const MATTER_LABEL: Record<EffectMatter, string> = {
  steel: 'Metal', fire: 'Fogo', frost: 'Gelo', storm: 'Raio', sonic: 'Onda de choque', ooze: 'Líquido', holy: 'Luz', shadow: 'Sombra', arcane: 'Energia arcana',
};
export const MOTION_LABEL: Record<MapEffect['motion'], string> = {
  projectile: 'Projétil', missiles: 'Vários projéteis em curva', arrow_shot: 'Flecha', blade: 'Corte', thrust: 'Estocada', blow: 'Pancada', impact_only: 'Só o impacto',
};
export const SCENE_LABEL: Record<StageScene, string> = {
  token: 'Um alvo', sphere: 'Esfera', cone: 'Cone', line: 'Linha', cylinder: 'Cilindro', cube: 'Cubo',
};
export const LAYER_LABEL: Record<EffectLayer['kind'], string> = {
  glow: 'Clarão', ring: 'Anel', smoke: 'Fumaça', particles: 'Partículas', rays: 'Raios de luz', lightning: 'Descargas', sigil: 'Círculo mágico',
};
export const PLACE_LABEL: Record<EffectLayer['place'], string> = { source: 'Em quem lança', path: 'No projétil', target: 'No alvo ou na área' };
export const FADE_LABEL: Record<EffectLayer['fade'], string> = { quick: 'Surge de uma vez e some', smooth: 'Cresce e some devagar', hold: 'Fica firme até o fim' };
export const layerName = ({ name, kind }: Pick<EffectLayer, 'name' | 'kind'>): string => name.trim() || LAYER_LABEL[kind];
const WEAPON_LABEL: Record<string, string> = { blade: 'Espada', point: 'Lança', club: 'Martelo', arrow: 'Flecha' };

/** `hit:frost` is said as "Gelo": the moment is the group it is listed in. */
export function soundLabel(name: string): string {
  const what = name.split(':')[1] ?? '';
  return WEAPON_LABEL[what] ?? (what in MATTER_LABEL ? MATTER_LABEL[what as EffectMatter] : what);
}

const FILES: Record<string, string> = {
  gem: 'Gema', 'cold-air': 'Ar frio', 'cold-snap': 'Estalo gelado', 'ice-crush': 'Gelo quebrando', 'spray-short': 'Jato de ar curto', 'spray-long': 'Jato de ar longo',
  thunder: 'Trovão', crack: 'Estampido', bang: 'Estouro', cannon: 'Canhão', flame: 'Labareda', slam: 'Pancada', thud: 'Baque', clank: 'Metal batendo', splash: 'Respingo',
  slime: 'Gosma', bubbles: 'Bolhas', shade: 'Espectro', 'magic-snap': 'Estalo mágico', chainmail: 'Cota de malha', 'sword-swing': 'Lâmina no ar', 'sword-clash': 'Espadas se chocando',
  feathers: 'Penas da flecha', charm: 'Encanto',
};
export function fileLabel(file: string): string {
  const [, name = file, number] = /^(.*?)(?:-(\d+))?\.\w+$/.exec(file) ?? [];
  return (FILES[name] ?? name) + (number ? ` ${number}` : '');
}
