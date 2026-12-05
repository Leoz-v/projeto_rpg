import { CUSTOM_BACKGROUND_ID, type CustomBackground } from '../schemas/character';
import type { Background } from '../schemas/source';
import type { Compendium } from '../srd';

/**
 * Antecedente próprio (SRD 5.2.1, "Creating a Background"; nota 0131): vira
 * um antecedente como os do compêndio, com o talento de Origem, as duas
 * perícias e a ferramenta no nível 1. `problems`: o talento que não é de
 * Origem e a ferramenta que não existe.
 */
export function customBackground(custom: CustomBackground, compendium: Pick<Compendium, 'feats' | 'items'>): { background: Background; problems: string[] } {
  const problems: string[] = [];
  const feat = compendium.feats.find((f) => f.id === custom.featId);
  if (feat?.category !== 'origin') problems.push(`${feat?.name ?? custom.featId} não é um talento de Origem.`);
  if (!compendium.items.some((i) => i.kind === 'tool' && i.id === custom.toolId)) problems.push(`Ferramenta desconhecida: ${custom.toolId}.`);
  const background: Background = {
    id: CUSTOM_BACKGROUND_ID,
    name: custom.name,
    abilityOptions: custom.abilityOptions,
    levels: [
      {
        level: 1,
        grants: [
          { kind: 'feat', featId: custom.featId },
          ...custom.skills.map((id) => ({ kind: 'effect' as const, effect: { type: 'grant_proficiency' as const, category: 'skill' as const, id } })),
          { kind: 'effect', effect: { type: 'grant_proficiency', category: 'tool', id: custom.toolId } },
        ],
      },
    ],
  };
  return { background, problems };
}

/** O item da linha `roll` (1 a 100) da tabela Trinkets (nota 0131). */
export const trinketItemId = (roll: number): string => `trinket_${String(roll).padStart(2, '0')}`;
