import { useRef, useState } from 'react';
import type { DerivedSheet, EquipmentGrant } from 'rules-engine';
import type { SessionCharacter } from '../../../shared/protocol';
import { confirmThen } from '../store/confirm';
import { sendIntent } from '../store/table';
import type { ProgressionSource } from '../../../shared/ipc';
import { COIN_LABEL } from './roll-tables/generated';

export function equipmentGrantSummary(grant: EquipmentGrant, names: Readonly<Record<string, string>>): string {
  return [
    ...grant.items.map(item => [names[item.itemId] ?? item.itemId, item.baseItemId ? names[item.baseItemId] ?? item.baseItemId : undefined, item.variantId, item.spellId ? names[item.spellId] ?? item.spellId : undefined].filter(Boolean).join(' · ') + ' × ' + String(item.quantity)),
    ...Object.entries(grant.currency ?? {}).flatMap(([coin, amount]) => amount > 0 ? [String(amount) + ' ' + COIN_LABEL[coin as keyof typeof COIN_LABEL]] : []),
  ].join(', ');
}

export function EquipmentGrantPanel({ record, sheet, names, isGm, inCombat, source }: { record: SessionCharacter; sheet: DerivedSheet; names: Readonly<Record<string, string>>; isGm: boolean; inCombat: boolean; source?: Pick<ProgressionSource, 'kind' | 'id'> | undefined }) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState<string | null>(null);
  const pending = useRef(false);
  const claims = record.equipmentClaims ?? [];
  const offers = (sheet.equipmentGrants ?? []).filter(offer => !source || source.kind === offer.source.kind && source.id === offer.source.id);
  const historical = source ? [] : claims.filter(claim => !(sheet.equipmentGrants ?? []).some(offer => offer.key === claim.key));
  if (!offers.length && !historical.length) return null;
  return <section className="stack" aria-label="Concessões de equipamento">
    <h4>Concessões de equipamento</h4>
    <p className="hint">O mestre entrega os itens ao inventário real. Uma concessão já entregue não é repetida ao editar a construção.</p>
    {offers.map(offer => {
      const claimed = claims.some(claim => claim.key === offer.key);
      const conflict = offer.choices.some(choice => claims.some(claim => claim.choices.some(previous => previous.key === choice.key && JSON.stringify(previous.picks) !== JSON.stringify(choice.picks))));
      const reason = claimed ? 'Entregue' : conflict ? 'Alternativa incompatível já entregue' : !sheet.complete ? 'Complete a construção' : inCombat || record.form ? 'Indisponível durante combate ou transformação' : 'Disponível para entrega pelo mestre';
      return <div key={offer.key} className="stack" data-equipment-grant={offer.key}>
        <strong>{offer.grant.name} · {offer.source.name}</strong>
        <span>{equipmentGrantSummary(offer.grant, names)}</span>
        <span className="hint">{reason}</span>
        {isGm && !claimed && <button type="button" disabled={busy || conflict || !sheet.complete || inCombat || !!record.form} onClick={() => {
          confirmThen({ title: 'Entregar ' + offer.grant.name + '?', detail: equipmentGrantSummary(offer.grant, names), action: 'Entregar equipamento' }, () => {
            if (pending.current) return;
            pending.current = true; setBusy(true); setError(null);
            void sendIntent({ kind: 'character.equipment_claim', data: { characterId: record.id, key: offer.key, expected: offer.grant, choices: offer.choices } })
              .then(refused => { setError(refused); }).catch((cause: unknown) => { setError(cause instanceof Error ? cause.message : String(cause)); }).finally(() => { pending.current = false; setBusy(false); });
          });
        }}>Entregar equipamento</button>}
      </div>;
    })}
    {historical.map(claim => <div key={claim.key} className="stack"><strong>{claim.grant.name} · {claim.sourceName}</strong><span>{equipmentGrantSummary(claim.grant,names)}</span><span className="hint">Entregue anteriormente; a fonte atual não declara mais esta concessão.</span></div>)}
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}
