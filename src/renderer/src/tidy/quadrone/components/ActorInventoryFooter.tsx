import { TidyTooltip } from '../tooltips/TooltipPortal';
import { TooltipButton } from '../tooltips/TooltipButton';
import { AttunementSummaryTooltip } from '../tooltips/QuadroneTooltips';
import { attunedInventoryItems } from '../tooltips/inventory-reference';
import { useId, type Dispatch, type SetStateAction } from 'react';
import { GameIcon } from './GameIcon';
import type { TidyCharacterContext } from '../types';
import type { Currency } from '../host-api';
import { resolveContainerCurrencyEdit, type ContainerCurrencyDraft } from '../sheets/container-currency';

const CURRENCIES = [
  { key: 'pp', abbr: 'PL', label: 'Platina' },
  { key: 'gp', abbr: 'PO', label: 'Ouro' },
  { key: 'ep', abbr: 'PE', label: 'Electro' },
  { key: 'sp', abbr: 'PP', label: 'Prata' },
  { key: 'cp', abbr: 'PC', label: 'Cobre' },
] as const;

/** ActorInventoryFooter.svelte at upstream f4e01c7.
 * Both instances share the one draft owned by InventoryTab. The original
 * height/width container queries determine which currency inputs are visible. */
export function ActorInventoryFooter({ ctx, variant, draft, setDraft, onBrowse }: {
  ctx: TidyCharacterContext; variant: 'inline' | 'pinned';
  draft: ContainerCurrencyDraft | null;
  setDraft: Dispatch<SetStateAction<ContainerCurrencyDraft | null>>;
  onBrowse?: () => void;
}) {
  const { character, sheet, canEdit, actions, unlocked } = ctx;
  const id = useId();
  const savedCurrency = character.inventory.currency;
  const attunedCount = sheet.attunement.used;
  const attunementMax = sheet.attunement.limit;
  const attunedItems = attunedInventoryItems(sheet.inventory);
  return <div className={`sheet-footer flexrow inventory-footer footer-${variant}`}>
    {variant === 'pinned' && <div className="footer-content-left flexrow flexshrink">
      <TidyTooltip content={<AttunementSummaryTooltip attunedItems={attunedItems} used={attunedCount} max={attunementMax} />} renderTrigger={trigger => <div {...trigger} className={`attunement-tracker flexshrink${unlocked ? ' flexrow' : ' pill pill-medium interactive'}${attunedCount > 0 ? ' attuned' : ''}${attunedCount > attunementMax ? ' overattuned' : ''}`}
        role="region" aria-label={`Itens sintonizados: ${attunedCount}/${attunementMax}${attunedItems.length ? ". " + attunedItems.map(item => item.name).join(", ") : ""}`} data-tooltip-direction="UP" tabIndex={0}>
        <i className={`fa-sun ${attunedCount > 0 ? 'fas highlighted color-icon-theme-highlight' : 'far color-text-lighter'}`} />
        <span className="value font-data-medium">{attunedCount}</span>
        <span className="separator">/</span>
        <span className="max font-label-medium">{attunementMax}</span>
        <span className="font-label-medium color-text-lighter">Sinton.</span>
      </div>} />
    </div>}
    <div className="currency-container flexrow flex1">
      {CURRENCIES.map(({ key, abbr, label }) => <label key={key} className="input-group" title={label}>
        <GameIcon name="coin" className={`currency ${key}`} />
        <input type="text" inputMode="numeric" id={id + '-' + key}
          aria-label={label} className={`currency-item uninput currency-${key}`} placeholder="0"
          value={draft?.key === key ? draft.text : savedCurrency[key]} disabled={!canEdit}
          onFocus={e => e.currentTarget.select()}
          onChange={e => {
            const text = e.target.value;
            if (!/^\d*$/.test(text)) return;
            setDraft(previous => ({ key, text, original: previous?.key === key ? previous.original : savedCurrency[key] }));
          }}
          onBlur={() => {
            if (draft?.key !== key) return;
            setDraft(null);
            if (!canEdit) return;
            const updated = resolveContainerCurrencyEdit(savedCurrency, draft);
            if (updated) void actions.updateCurrency(updated);
          }}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        />
        <span className={`denomination ${key}`} data-denom={key}>{abbr}</span>
      </label>)}
    </div>
    {variant === 'pinned' && canEdit && onBrowse && <div className="footer-content-right flexrow flexshrink">
      <TooltipButton type="button" aria-label="Adicionar item" title="Adicionar item do compêndio"
        className="button button-icon-only button-primary item-create flexshrink" onClick={onBrowse}>
        <i className="fas fa-plus" />
      </TooltipButton>
    </div>}
  </div>;
}

/** ActorInventoryFooter.svelte with useAttunement=false and no mutation capability. */
export function ReadOnlyActorInventoryFooter({ currency }: { currency: Currency }) {
  const id = useId();
  return <div className="sheet-footer flexrow inventory-footer footer-pinned">
    <div className="currency-container flexrow flex1" aria-label="Tesouro do grupo">
      {CURRENCIES.map(({ key, abbr, label }) => <label key={key} className="input-group" title={label}>
        <GameIcon name="coin" className={`currency ${key}`} />
        <input type="text" id={id + '-' + key} aria-label={label} className={`currency-item uninput currency-${key}`}
          value={currency[key]} readOnly disabled />
        <span className={`denomination ${key}`} data-denom={key}>{abbr}</span>
      </label>)}
    </div>
  </div>;
}
