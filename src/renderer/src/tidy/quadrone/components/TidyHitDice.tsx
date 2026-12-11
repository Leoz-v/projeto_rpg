import { TooltipButton } from '../tooltips/TooltipButton';
import { useId, useRef, useState, type CSSProperties } from 'react';
import type { TidyCharacterContext } from '../types';
import { availableHitDice } from '../labels';
import { SafeExtension } from './ExtensionBoundary';

const configTitle = 'Dados de Vida';

function isSupportedDie(die: number): die is 6 | 8 | 10 | 12 {
  return die === 6 || die === 8 || die === 10 || die === 12;
}

/** Standalone fallback for hosts that do not inject HitDiceControl.
 * Only the authoritative host may spend a die, roll healing or recover dice.
 */
function HitDicePools({ ctx }: { ctx: TidyCharacterContext }) {
  const { character, sheet, view, canEdit, adapter } = ctx;
  const pools = availableHitDice(sheet.hitDice, character.hitDiceSpent);
  const resting = view.state.rest?.kind === 'short' &&
    view.state.rest.characterIds.includes(character.id);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const spend = async (die: number) => {
    if (pending.current || !canEdit || !resting || !isSupportedDie(die) ||
      !pools.some(pool => pool.die === die && pool.available > 0)) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      setError(await adapter.spendHitDie(character.id, die));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      {pools.length === 0 ? <p className="color-text-lighter">Nenhum Dado de Vida.</p> : (
        <table className="breakdown">
          <thead>
            <tr><th>Dado</th><th>Disponíveis</th><th>Máximo</th>{resting && canEdit && <th>Ação</th>}</tr>
          </thead>
          <tbody>
            {pools.map(pool => (
              <tr key={pool.die}>
                <td>d{pool.die}</td><td>{pool.available}</td><td>{pool.count}</td>
                {resting && canEdit && (
                  <td>
                    {isSupportedDie(pool.die) && (
                      <TooltipButton type="button" className="button button-small"
                        disabled={busy || pool.available === 0}
                        aria-label={`Gastar Dado de Vida d${pool.die}`}
                        onClick={() => { void spend(pool.die); }}>
                        Gastar
                      </TooltipButton>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}

/** Native CharacterSheet.svelte hit-dice meter/configuration triggers.
 * Foundry's configuration application is replaced by the existing host control.
 */
export function TidyHitDice({ ctx }: { ctx: TidyCharacterContext }) {
  const { hd, canEdit, unlocked, slots } = ctx;
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const openConfig = () => {
    if (!dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    setOpen(true);
  };
  const closeConfig = () => {
    dialog.current?.close();
    setOpen(false);
  };

  return (
    <div className="hd-row-container aux-config">
      <TooltipButton type="button" className="unbutton hd-row aux-config-target"
        aria-label={configTitle} title={`Dados de Vida disponíveis: ${hd.current} / ${hd.max}`}
        aria-haspopup="dialog" aria-expanded={open}
        data-action="showConfiguration" data-config="hitDice" onClick={openConfig}>
        <div className="meter progress hit-die view-only"
          style={{ '--bar-percentage': `${hd.pct}%` } as CSSProperties}>
          <span className="label">
            <div className="value">{hd.current}</div>
            <div className="separator color-text-gold">/</div>
            <div className="max">{hd.max}</div>
            <div className="hd-label">DV</div>
          </span>
        </div>
      </TooltipButton>
      {unlocked && canEdit && (
        <TooltipButton type="button" className="button button-borderless button-icon-only button-config"
          aria-label={configTitle} title={configTitle}
          aria-haspopup="dialog" aria-expanded={open}
          data-action="showConfiguration" data-config="hitDice" onClick={openConfig}>
          <i className="fas fa-cog" />
        </TooltipButton>
      )}
      <dialog ref={dialog} className="tidy-hit-dice-config" aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        onCancel={event => { event.preventDefault(); event.stopPropagation(); closeConfig(); }}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closeConfig();
          }
        }}>
        <div className="flexrow">
          <h2 id={titleId} className="flex1">{configTitle}</h2>
          <TooltipButton type="button" className="button button-borderless button-icon-only"
            aria-label="Fechar Dados de Vida" title="Fechar" onClick={closeConfig}>
            <i className="fas fa-times" />
          </TooltipButton>
        </div>
        {open && (
          <div className="flexcol">
            {slots.hitDiceControl ? (
              <SafeExtension id="hit-dice-config" context={ctx}
                render={() => slots.hitDiceControl?.({ ctx })} />
            ) : <HitDicePools ctx={ctx} />}
          </div>
        )}
      </dialog>
    </div>
  );
}
