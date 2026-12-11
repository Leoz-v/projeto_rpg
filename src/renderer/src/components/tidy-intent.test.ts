import { describe, expect, it } from 'vitest';
import { toTidyIntentResult } from './tidy-intent';

describe('toTidyIntentResult', () => {
  it('preserves applied intent and revision', () => {
    const result = { ok: true, value: { status: 'applied', rev: 3 } } as const;
    expect(toTidyIntentResult(result)).toBe(result);
  });

  it('does not report a pending approval as applied', () => {
    const result = { ok: true, value: { status: 'pending_gm' } } as const;
    expect(toTidyIntentResult(result)).toBe(result);
  });

  it('preserves the Host rejection code and message', () => {
    const result = { ok: true, value: { status: 'rejected', code: 'not_allowed', message: 'Só o mestre faz isso.' } } as const;
    expect(toTidyIntentResult(result)).toBe(result);
  });

  it('keeps an IPC error', () => {
    const result = { ok: false, error: { code: 'table_error', message: 'Sem mesa.' } } as const;
    expect(toTidyIntentResult(result)).toBe(result);
  });
});
