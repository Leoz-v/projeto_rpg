import { applyProseFormat, proseShortcut, type ProseFormat } from '../../../components/prose-format';
import { useRef, useState, type TextareaHTMLAttributes } from 'react';
import { SheetProse } from './SheetProse';

type Format = Extract<ProseFormat, 'bold' | 'italic' | 'strike' | 'heading' | 'subheading' | 'bullet' | 'numbered' | 'quote' | 'divider' | 'table' | 'paragraph'>;
const buttons: { format: Format; label: string; icon: string }[] = [
  { format: 'bold', label: 'Negrito', icon: 'fa-bold' },
  { format: 'italic', label: 'Itálico', icon: 'fa-italic' },
  { format: 'strike', label: 'Tachado', icon: 'fa-strikethrough' },
  { format: 'heading', label: 'Título', icon: 'fa-heading' },
  { format: 'subheading', label: 'Subtítulo', icon: 'fa-text-height' },
  { format: 'paragraph', label: 'Parágrafo', icon: 'fa-paragraph' },
  { format: 'bullet', label: 'Lista com marcadores', icon: 'fa-list-ul' },
  { format: 'numbered', label: 'Lista numerada', icon: 'fa-list-ol' },
  { format: 'quote', label: 'Citação', icon: 'fa-quote-left' },
  { format: 'table', label: 'Tabela', icon: 'fa-table' },
  { format: 'divider', label: 'Separador', icon: 'fa-minus' },
];

const SHEET_SHORTCUTS = new Set<ProseFormat>(['bold', 'italic', 'strike', 'heading', 'bullet', 'numbered']);

export function formatProse(value: string, first: number, last: number, format: Format) {
  return applyProseFormat(value, first, last, format);
}

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value: string; onValueChange: (value: string) => void; showPreviewToggle?: boolean
};
/** Controlled editor with a safe live visual preview and original text preserved. */
export function SheetProseEditor({ value, onValueChange, disabled, maxLength, showPreviewToggle = true, ...props }: Props) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const format = (kind: Format) => {
    const node = input.current;
    if (disabled || !node) return;
    const next = formatProse(value, node.selectionStart, node.selectionEnd, kind);
    if (maxLength !== undefined && next.value.length > maxLength) return;
    onValueChange(next.value);
    node.focus();
    requestAnimationFrame(() => { if (input.current === node) node.setSelectionRange(next.start, next.end); });
  };
  return <div className="tidy-prose-editor flexcol">
    <div className="flexrow tidy-prose-toolbar" role="toolbar" aria-label="Formatação">
      {buttons.map(button => <button key={button.format} type="button" className="button button-secondary button-icon-only"
        title={button.label} aria-label={button.label} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => format(button.format)}>
        <i className={'fas ' + button.icon} aria-hidden="true"/></button>)}
      {showPreviewToggle && <button type="button" className="button button-secondary tidy-prose-preview-toggle" aria-expanded={preview}
        onClick={() => setPreview(value => !value)}><i className="fas fa-eye" aria-hidden="true"/> {preview ? 'Ocultar prévia' : 'Visualizar formatação'}</button>}
    </div>
    <textarea {...props} ref={input} value={value} disabled={disabled} maxLength={maxLength} onChange={event => onValueChange(event.target.value)}
      onKeyDown={event => {
        props.onKeyDown?.(event);
        if (event.defaultPrevented || event.nativeEvent.isComposing) return;
        const shortcut = proseShortcut(event);
        if (shortcut && SHEET_SHORTCUTS.has(shortcut)) { event.preventDefault(); format(shortcut as Format); }
      }}/>
    {showPreviewToggle && preview && <div className="tidy-prose-preview" role="region" aria-label="Prévia de formatação">
      <h5 className="font-label-medium color-text-lighter">Prévia</h5>
      {value.trim() ? <SheetProse value={value}/> : <p className="color-text-lighter">Sem texto.</p>}
    </div>}
  </div>;
}
