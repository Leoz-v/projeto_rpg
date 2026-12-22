import { TooltipButton } from '../tooltips/TooltipButton';
import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import type { TidyCharacterContext } from '../types';
import { decideHpDraft, type HpField } from '../features/hp-draft';

const FIELD_LABELS = { value: 'PV atuais', temp: 'PV temporários', max: 'PV máximos', tempMax: 'Ajuste temporário de PV máximos' } as const;
const FIELD_HINTS = {
  value: 'Use +N para curar ou -N para causar dano. Reduzir o valor também aplica dano; PV temporários absorvem o dano primeiro.',
  temp: 'Use +N, -N ou um valor total de PV temporários.',
  max: 'Cria um ajuste removível na aba Efeitos; não altera a ficha base.',
  tempMax: 'Valor absoluto assinado, positivo ou negativo; zero remove o ajuste sem alterar o máximo base.',
} as const;
const FIELD_ACTIONS = { value: 'applyHpValue', temp: 'applyTempHp', max: 'applyMaxHp' } as const;

type HpEdit = { field: HpField; opened: number; value: string };
type HitPointsContext = Pick<TidyCharacterContext, 'hp' | 'canEdit' | 'isGm' | 'unlocked' | 'setErrorBanner'> & {
  actions: Pick<TidyCharacterContext['actions'], typeof FIELD_ACTIONS[keyof typeof FIELD_ACTIONS]>;
};

interface MaximumControl {
  /** NPCs have an instance maximum; PCs adjust their derived maximum. */
  hint: string;
  temporaryMaximum?: { base: number; value: number; enabled: boolean; apply: (raw: string) => Promise<string | null> };
  renderAfterRow: (control: ReactNode) => ReactNode;
}

export function CharacterHitPoints({ ctx, maximumControl }: { ctx: HitPointsContext; maximumControl?: MaximumControl }) {
  const { hp, actions, canEdit, isGm, unlocked, setErrorBanner } = ctx;
  const [edit, setEdit] = useState<HpEdit | null>(null);
  const [saving, setSaving] = useState(false);
  const editRef = useRef<HpEdit | null>(null);
  const pending = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const valueButton = useRef<HTMLButtonElement>(null);
  const tempButton = useRef<HTMLButtonElement>(null);
  const maxButton = useRef<HTMLButtonElement>(null);
  const tempMaxButton = useRef<HTMLButtonElement>(null);
  const restoreTo = useRef<HpField | null>(null);
  const maxAllowed = canEdit && (maximumControl !== undefined || (isGm && unlocked));
  const tempMaxAllowed = canEdit && maximumControl?.temporaryMaximum?.enabled === true;
  const allowed = (field: HpField) => canEdit && (field === 'max' ? maxAllowed : field === 'tempMax' ? tempMaxAllowed : true);
  const valueFor = (field: HpField) => field === 'tempMax' ? maximumControl?.temporaryMaximum?.value ?? 0
    : field === 'max' ? maximumControl?.temporaryMaximum?.base ?? hp.max : hp[field];
  const openedField = edit && allowed(edit.field) ? edit.field : undefined;
  const hintFor = (field: HpField) => field === 'max' ? maximumControl?.hint ?? FIELD_HINTS.max : FIELD_HINTS[field];

  const replaceEdit = (next: HpEdit | null) => {
    editRef.current = next;
    setEdit(next);
  };
  useEffect(() => {
    if (edit && !openedField) replaceEdit(null);
  }, [edit, openedField]);
  useEffect(() => {
    if (openedField) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (restoreTo.current) {
      const target = restoreTo.current;
      restoreTo.current = null;
      const element = target === 'value' ? valueButton.current : target === 'max' ? maxButton.current ?? tempButton.current : target === 'tempMax' ? tempMaxButton.current ?? tempButton.current : tempButton.current;
      element?.focus();
    }
  }, [openedField]);

  const open = (field: HpField) => {
    if (!allowed(field) || pending.current) return;
    const opened = valueFor(field);
    replaceEdit({ field, opened, value: String(opened) });
  };
  const close = (restoreFocus: boolean) => {
    if (restoreFocus) restoreTo.current = editRef.current?.field ?? null;
    replaceEdit(null);
  };
  const commit = async (restoreFocus: boolean) => {
    const draft = editRef.current;
    if (!draft || pending.current || !allowed(draft.field)) return;
    const decision = decideHpDraft(draft.field, draft.opened, valueFor(draft.field), draft.value);
    if (decision === 'conflict') {
      setErrorBanner(`${FIELD_LABELS[draft.field]} mudaram durante a edição. Abra o campo novamente para usar o valor atualizado.`);
      close(restoreFocus);
      return;
    }
    if (decision === 'unchanged') {
      close(restoreFocus);
      return;
    }

    // Enter and a following blur may happen before React unmounts the input.
    pending.current = true;
    setSaving(true);
    if (!restoreFocus) close(false);
    try {
      const error = await (draft.field === 'tempMax' ? maximumControl?.temporaryMaximum?.apply(draft.value) : actions[FIELD_ACTIONS[draft.field]](draft.value));
      if (!error && restoreFocus && editRef.current === draft) {
        const active = inputRef.current?.ownerDocument.activeElement;
        const editor = draft.field === 'value' ? inputRef.current : inputRef.current?.closest('.hp-overlay-bar');
        close(Boolean(active && editor?.contains(active)));
      }
    } catch (error) {
      setErrorBanner(error instanceof Error ? error.message : String(error));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Enter') void commit(true);
      else if (!pending.current) close(true);
    }
  };
  const input = (field: HpField) => <input key={field} ref={inputRef} type="text"
    className={field === 'value' ? 'hp-input' : 'hp-temp-input'}
    aria-label={field === 'value' ? 'Alterar pontos de vida (aceita +N, -N ou valor)' : FIELD_LABELS[field]}
    inputMode={field === 'max' ? 'numeric' : undefined}
    title={hintFor(field)} readOnly={saving} value={edit?.value ?? ''} onKeyDown={keyDown}
    onChange={event => { if (editRef.current && !pending.current) replaceEdit({ ...editRef.current, value: event.target.value }); }}
    onBlur={field === 'value' ? () => { if (editRef.current?.field === 'value') void commit(false); } : undefined} />;

  const maxControl = maxAllowed && <TooltipButton ref={maxButton} type="button" disabled={saving}
    className={maximumControl ? 'button button-borderless npc-hp-max-button' : 'button button-borderless button-icon-only button-config aux-config-target editMode'}
    aria-label={maximumControl ? 'Alterar PV máximos' : 'Configurar pontos de vida'} title={maximumControl?.hint ?? 'Ajustar PV máximos'} onClick={() => open('max')} onContextMenu={event => { if (tempMaxAllowed) { event.preventDefault(); open('tempMax'); } }}>
    {maximumControl ? 'Max' : <i className="fas fa-cog" aria-hidden="true" />}
  </TooltipButton>;

  const tempMaxControl = maximumControl?.temporaryMaximum && <TooltipButton ref={tempMaxButton} type="button" disabled={!tempMaxAllowed || saving}
    className="button button-borderless npc-hp-max-button" aria-label="Ajustar PV máximos temporários"
    title={FIELD_HINTS.tempMax} onClick={() => open('tempMax')}>
    {maximumControl.temporaryMaximum.value === 0 ? '±' : (maximumControl.temporaryMaximum.value > 0 ? '+' : '') + maximumControl.temporaryMaximum.value}
  </TooltipButton>;

  return <><div className="hp-row flexrow aux-config tidy-hp-row">
    <div className={`meter progress hit-points${hp.pct === 0 ? ' empty' : ''}`}
      style={{ '--bar-percentage': `${hp.pct}%` } as CSSProperties}>
      {openedField === 'value' ? input('value') : <TooltipButton ref={valueButton} type="button" className="label pointer"
        disabled={!canEdit || saving} title={FIELD_HINTS.value} aria-label={`PV atuais: ${hp.value} de ${hp.max}`}
        onClick={() => open('value')} onContextMenu={event => { if (canEdit) { event.preventDefault(); open(!maximumControl && isGm && unlocked ? 'max' : 'temp'); } }}>
        <span className="value">{hp.value}</span><span className="separator">/</span><span className="max">{hp.max}</span>
      </TooltipButton>}
    </div>
    {hp.temp > 0 ? <TooltipButton ref={tempButton} type="button" className="temp-hp label pointer" title={FIELD_HINTS.temp}
      aria-label={`PV temporários: ${hp.temp}`} disabled={!canEdit || saving}
      onClick={() => open('temp')} onContextMenu={event => { if (tempMaxAllowed) { event.preventDefault(); open('tempMax'); } else if (!maximumControl && canEdit && isGm && unlocked) { event.preventDefault(); open('max'); } }}>
      <span className="modifier font-label-large color-text-lighter">+</span>
      <span className="value font-data-large color-text-default">{hp.temp}</span>
    </TooltipButton> : canEdit && <TooltipButton ref={tempButton} type="button" className="button button-borderless button-icon-only temp-hp"
      aria-label="PV temporários" title="Definir PV temporários" disabled={saving}
      onClick={() => open('temp')} onContextMenu={event => { if (tempMaxAllowed) { event.preventDefault(); open('tempMax'); } else if (!maximumControl && isGm && unlocked) { event.preventDefault(); open('max'); } }}>
      <i className="fas fa-hand-holding-heart" aria-hidden="true" />
    </TooltipButton>}
    {!maximumControl && maxControl}
    {(openedField === 'max' || openedField === 'temp' || openedField === 'tempMax') && <div className="hp-overlay-bar flexrow" role="group"
      aria-label={FIELD_LABELS[openedField]} aria-busy={saving}>
      <span className="font-label-medium color-text-gold">{openedField === 'max' ? 'Máx.' : openedField === 'tempMax' ? 'Máx. temp.' : 'Temp.'}</span>
      {input(openedField)}
      <TooltipButton type="button" className="button-borderless button-icon-only" disabled={saving}
        aria-label={`Aplicar ${FIELD_LABELS[openedField]}`} title="Aplicar" onClick={() => void commit(true)}>
        <i className="fas fa-check" aria-hidden="true" />
      </TooltipButton>
      <TooltipButton type="button" className="button-borderless button-icon-only" disabled={saving}
        aria-label="Fechar ajuste de PV" onClick={() => close(true)}>
        <i className="fas fa-times" aria-hidden="true" />
      </TooltipButton>
    </div>}
  </div>{maximumControl?.renderAfterRow(<>{maxControl}{tempMaxControl}</>)}</>;
}
