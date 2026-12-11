import { createContext } from 'react';
import type { ProjetoRpgTidyApi } from '../ProjetoRpgTidyApi';

export const SectionCommandScope = createContext<{
  api: ProjetoRpgTidyApi;
  documentId: string;
  canEdit: boolean;
  onError?: (message: string) => void;
} | null>(null);
