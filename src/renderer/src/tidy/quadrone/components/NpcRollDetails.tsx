import { useEffect, useId, useRef } from 'react';
import type { NpcRollPreview, NpcRollTarget } from '../host-api';
import { ABILITY_LABEL, SKILL_LABEL, signed } from '../labels';

export function npcRollKey(target: NpcRollTarget): string {
  return target.kind === 'skill' ? 'skill:' + target.skill
    : target.kind === 'tool' ? JSON.stringify(['tool', target.toolId, target.ability, target.skill])
      : target.kind === 'initiative' ? 'initiative' : target.kind + ':' + target.ability;
}

export function npcRollLabel(target: NpcRollTarget): string {
  switch (target.kind) {
    case 'ability': return 'Teste de ' + ABILITY_LABEL[target.ability].long;
    case 'save': return 'Salvaguarda de ' + ABILITY_LABEL[target.ability].long;
    case 'skill': return SKILL_LABEL[target.skill];
    case 'tool': return 'Ferramenta: ' + target.toolId;
    case 'initiative': return 'Iniciativa';
  }
}

export function findNpcRollPreview(previews: readonly NpcRollPreview[] | undefined, target: NpcRollTarget) {
  const key = npcRollKey(target);
  const matches = previews?.filter(preview => npcRollKey(preview.target) === key) ?? [];
  const preview = matches[0];
  return matches.length === 1 && preview && Number.isFinite(preview.modifier) ? preview : undefined;
}

/** A contextual preview is a display value only; never pass it to a roll request. */
export function npcDisplayedModifier(base: number | undefined, preview?: NpcRollPreview): number | undefined {
  return preview && Number.isFinite(preview.modifier) ? preview.modifier : base;
}

export function npcRollModeLabel(preview: NpcRollPreview): string {
  return preview.mode === 'advantage' ? 'Vantagem' : preview.mode === 'disadvantage' ? 'Desvantagem'
    : preview.advantage.length && preview.disadvantage.length ? 'Normal (vantagem e desvantagem se anulam)' : 'Normal';
}

export function npcRollTooltip(preview: NpcRollPreview | undefined, fallback: string): string {
  if (!preview) return fallback;
  return [fallback, 'Prévia contextual (estado visível): ' + signed(preview.modifier),
    npcRollModeLabel(preview),
    ...preview.bonusDice.map(die => (die.subtract ? '−' : '+') + die.dice + ' (' + die.source + ')'),
    'Consulte Modificadores para ver a conta. A rolagem é resolvida pelo Host.',
  ].join('\n');
}

/** Small host-specific status marker inside existing native roll buttons. */
export function NpcRollIndicator({ preview, base }: { preview?: NpcRollPreview; base?: number }) {
  if (!preview) return null;
  const icon = preview.mode === 'advantage' ? 'fa-angles-up'
    : preview.mode === 'disadvantage' ? 'fa-angles-down'
    : preview.advantage.length && preview.disadvantage.length ? 'fa-equals'
    : preview.modifier !== base || preview.bonusDice.length || preview.rules.length || preview.reminders.length ? 'fa-calculator' : null;
  if (!icon) return null;
  return <i className={`fa-solid ${icon} color-text-lighter font-label-small`} aria-hidden="true" />;
}

/** Reuse native sheet dialog styling; selecting a target is inspection only. */
export function NpcRollDetails({ previews, target, onSelect, onClose }: {
  previews?: readonly NpcRollPreview[];
  target: NpcRollTarget;
  onSelect: (target: NpcRollTarget) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const key = npcRollKey(target);
  const preview = findNpcRollPreview(previews, target);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  return <dialog ref={ref} className="tidy-skill-config" aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
    <h2 id={heading}>Modificadores contextuais</h2>
    <p className="font-default-small">Prévia do estado visível, sem declaração manual. O Host recalcula no momento da rolagem; efeitos ocultos podem alterar o resultado.</p>
    <label className="flexrow">Teste
      <select value={key} onChange={event => {
        const selected = previews?.find(row => npcRollKey(row.target) === event.target.value);
        if (selected) onSelect(selected.target);
      }}>
        {!preview && <option value={key}>{npcRollLabel(target)}</option>}
        {previews?.map(row => <option key={npcRollKey(row.target)} value={npcRollKey(row.target)}>{row.label ?? npcRollLabel(row.target)}</option>)}
      </select>
    </label>
    {preview ? <>
      <table className="breakdown">
        <tbody>{preview.parts.map((part, index) => <tr key={index}><td>{part.label}</td><td>{signed(part.value)}</td></tr>)}</tbody>
        <tfoot><tr><td>Modificador total</td><td>{signed(preview.modifier)}</td></tr></tfoot>
      </table>
      <p><strong>Modo:</strong> {npcRollModeLabel(preview)}</p>
      {preview.advantage.length > 0 && <p>Vantagem: {preview.advantage.join(', ')}</p>}
      {preview.disadvantage.length > 0 && <p>Desvantagem: {preview.disadvantage.join(', ')}</p>}
      {preview.bonusDice.map((die, index) => <p key={'die:' + index}>{die.subtract ? '−' : '+'}{die.dice} — {die.source} (rolado pelo Host)</p>)}
      {preview.rules.map((rule, index) => <p key={'rule:' + index}>{rule.source} — {rule.rule}</p>)}
      {preview.reminders.map((note, index) => <p key={'note:' + index} className="color-text-lighter">{note}</p>)}
    </> : <p role="status">Prévia indisponível ou atualizando. Nenhum valor contextual foi presumido.</p>}
    <button type="button" className="button button-secondary" onClick={onClose}>Fechar</button>
  </dialog>;
}
