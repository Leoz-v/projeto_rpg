import { describe, expect, it } from 'vitest';
import { toTidyIntentResult } from './tidy-intent';

describe('toTidyIntentResult', () => {
  it('accepts an applied intent', () => {
    expect(toTidyIntentResult({ ok: true, value: { status: 'applied', rev: 3 } })).toEqual({ ok: true, value: { accepted: true } });
  });

  it('accepts an intent waiting for the GM', () => {
    expect(toTidyIntentResult({ ok: true, value: { status: 'pending_gm' } })).toEqual({ ok: true, value: { accepted: true } });
  });

  it('refuses a rejected intent with the Host message', () => {
    expect(toTidyIntentResult({ ok: true, value: { status: 'rejected', code: 'not_allowed', message: 'Só o mestre faz isso.' } })).toEqual({
      ok: true,
      value: { accepted: false, reason: 'Só o mestre faz isso.' },
    });
  });

  it('keeps an IPC error', () => {
    const failed = { ok: false as const, error: { code: 'table_error' as const, message: 'Sem mesa.' } };
    expect(toTidyIntentResult(failed)).toBe(failed);
  });
});
