import { createContext } from 'react';
import type { DiceChatReveal } from './chat-reveal';

export const DiceChatRevealContext = createContext<DiceChatReveal | null>(null);
