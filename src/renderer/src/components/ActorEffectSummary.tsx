import { effectTypeLabel } from './effect-presentation';
import type { VisualEffectEntry } from './active-effects-model';

/** React counterpart of Quadrone TidyEffectSummary: description, changes, property pills. */
export function ActorEffectSummary({ row, openSource, showSource = true, showDuration = true }: { row: VisualEffectEntry; openSource?: () => void; showSource?: boolean; showDuration?: boolean }) {
  const pills = [{ label: row.category === 'inactive' ? 'Inativo' : row.category === 'temporary' ? 'Temporário' : 'Passivo' }, ...(row.pills ?? []), ...(row.stateLabel ? [{ label: row.stateLabel }] : [])];
  return <div className="editor-rendered-content" data-tidy-sheet-part="item-summary" data-effect-summary="">
    {row.description && !row.changes?.length && <p>{row.description}</p>}
    {showDuration && row.durationLabel && <p>Duração: {row.durationLabel}</p>}
    {showSource && row.sourceLabel && <p>Fonte: {openSource ? <button type="button" className="unbutton" onClick={openSource}>{row.sourceLabel}</button> : row.sourceLabel}</p>}
    {row.changes && row.changes.length > 0 && <table className="effect-summary-changes-table">
      <colgroup><col width="50%" /><col width="20%" /><col width="30%" /></colgroup>
      <thead><tr><th scope="col">Chave</th><th scope="col">Tipo</th><th scope="col">Valor</th></tr></thead>
      <tbody>{row.changes.map((change, i) => <tr key={i}>
        <td className="break-word"><span className="effect-label flexcol">
          <span className="effect-change-key">{effectTypeLabel(change.key)}</span>
          <span className="effect-change-name font-label-small color-text-gold-emphasis">{change.name}</span>
        </span></td>
        <td>{change.icon && <i className={'fa-solid ' + change.icon + ' effect-change-mode-icon color-text-lightest'} aria-hidden="true" />} <span className="effect-change-mode-label font-label-medium">{change.mode}</span></td>
        <td title={change.value} className="break-word">{change.value.split('\n').map((line, index) => <div key={index}>{line}</div>)}</td>
      </tr>)}</tbody>
    </table>}
    <div className="inline-wrapped-elements" data-tidy-sheet-part="item-property-list">
      {pills.filter((pill, index) => pills.findIndex(other => other.label === pill.label) === index).map(pill => <span key={pill.label} className="tag">{pill.label}</span>)}
    </div>
    {!row.action && !row.rulesReference && row.category !== 'inactive' && <p className="hint">Encerramento gerenciado pelo Host.</p>}
  </div>;
}
