import type { Currency } from '../host-api';

export interface ContainerCurrencyDraft {
  key: keyof Currency;
  text: string;
  original: number;
}

export type CurrencyEditResult =
  | { status: 'updated'; currency: Currency }
  | { status: 'unchanged' | 'conflict' | 'invalid' };

/** Absolute edits require the original denomination to match; relative edits
 * apply to the latest host value. Never convert or transfer currency here. */
export function containerCurrencyEditResult(currency: Currency, draft: ContainerCurrencyDraft): CurrencyEditResult {
  const current = currency[draft.key];
  const text = draft.text.trim();
  if (!Number.isSafeInteger(current) || current < 0 || !/^(?:[+-=]?\d+)?$/.test(text)) return { status: 'invalid' };
  const relative = text.startsWith('+') || text.startsWith('-');
  if (!relative && current !== draft.original) return { status: 'conflict' };
  const amount = text === '' ? 0 : Number(text.startsWith('=') ? text.slice(1) : text);
  const value = relative ? current + amount : amount;
  if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(value) || value < 0) return { status: 'invalid' };
  if (value === current) return { status: 'unchanged' };
  return { status: 'updated', currency: { ...currency, [draft.key]: value } };
}

/** Preserve the existing public helper contract. */
export function resolveContainerCurrencyEdit(currency: Currency, draft: ContainerCurrencyDraft): Currency | null {
  const result = containerCurrencyEditResult(currency, draft);
  return result.status === 'updated' ? result.currency : null;
}
