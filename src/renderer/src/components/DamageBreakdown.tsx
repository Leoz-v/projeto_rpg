import type { ReactNode } from 'react';
import type { ChatEntry } from '../../../shared/protocol';
import { DAMAGE_LABEL, signed } from './sheet-labels';

type DamageGroup = Extract<ChatEntry, { kind: 'damage_roll' }>['groups'][number];

/**
 * A conta do dano no chat (nota 0402): fórmula, dados e tipo em colunas, depois
 * o que mudou o dano e, por último, o total. Lida de cima para baixo, ela fecha.
 */
export function DamageBreakdown({ groups, bonus = 0, defenses = [], total, label = 'Dano' }: {
  groups: readonly DamageGroup[]; bonus?: number; defenses?: readonly string[]; total: number; label?: ReactNode;
}) {
  // Com um grupo só e nada que o mude, o subtotal repetiria o total.
  const subtotals = groups.length > 1 || bonus !== 0 || defenses.length > 0;
  return (
    <>
      <div className="damage-groups">
        {groups.map((g, i) => (
          <p key={i}>
            <code>{g.dice}</code>
            <span className="damage-dice">
              {g.rolls.map((r, ri) => (
                <span key={ri} className="die" title={r.rolled !== undefined ? `rolou ${r.rolled}` : `d${r.sides}`}>
                  {r.custom?.effectiveScore ?? r.custom?.score ?? r.value}
                </span>
              ))}
            </span>
            <span className="damage-kind">
              {DAMAGE_LABEL[g.type].toLowerCase()}{g.source ? ` (${g.source})` : ''}{subtotals && <> <b>{g.total}</b></>}
            </span>
          </p>
        ))}
        {bonus !== 0 && (
          <p>
            <span className="damage-kind">bônus <b>{signed(bonus)}</b></span>
          </p>
        )}
      </div>
      {defenses.map((d, i) => <p key={i} className="hint damage-defense">{d}</p>)}
      <DamageTotal label={label}>{total}</DamageTotal>
    </>
  );
}

export function DamageTotal({ label = 'Dano', children }: { label?: ReactNode; children: ReactNode }) {
  return (
    <p className="roll-result damage-total">
      <span>{label}</span>
      <span className="total">= {children}</span>
    </p>
  );
}
