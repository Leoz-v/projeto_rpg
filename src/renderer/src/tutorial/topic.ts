import type { ComponentProps } from 'react';
import type { Icon } from '../components/Icon';
import type { TableTool } from '../components/TableTools';
import type { TutorialPlace } from './progress';

/** O formato de um assunto do tutorial, no percurso básico (nota 0312) e nos guias avançados (nota 0329). */

/** O que a tela precisa mostrar antes do passo. */
export interface TutorialNeeds {
  tool?: TableTool;
  chat?: true;
  /** Na tela inicial: o formulário do mestre ou o do jogador. */
  lobby?: 'host' | 'join';
  /** O `id` de uma seção recolhível do painel, aberta só durante o passo. */
  section?: string;
}

export interface TutorialStep {
  title: string;
  text: string;
  /** Detalhes em lista, depois do texto. */
  tips?: readonly string[];
  /** Atalhos: a tecla ou o gesto, e o que faz. */
  keys?: readonly (readonly [string, string])[];
  /** Sem alvo, o passo fica no centro da tela. */
  target?: string;
  needs?: TutorialNeeds;
  /** O que dizer quando o alvo não está na tela (ex.: sem mapa aberto). */
  missing?: string;
}

export interface TutorialTopic {
  id: string;
  title: string;
  summary: string;
  icon: ComponentProps<typeof Icon>['name'];
  places: readonly TutorialPlace[];
  steps: readonly TutorialStep[];
}

export const GM = ['gm'] as const;
export const PLAYER = ['player'] as const;
export const TABLE = ['gm', 'player'] as const;

export const NO_MAP = 'Aparece quando há um mapa aberto na mesa.';
