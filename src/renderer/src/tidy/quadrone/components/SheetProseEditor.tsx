import { useRef, useState, type TextareaHTMLAttributes } from 'react';
import { SheetProse } from './SheetProse';

type Format = 'bold' | 'italic' | 'strike' | 'heading' | 'subheading' | 'bullet' | 'numbered' | 'quote' | 'divider' | 'paragraph';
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
  { format: 'divider', label: 'Separador', icon: 'fa-minus' },
];

export function formatProse(value: string, first: number, last: number, format: Format) {
  if (format === 'bold' || format === 'italic' || format === 'strike') {
    const marker = format === 'bold' ? '**' : format === 'italic' ? '*' : '~~';
    const selected = value.slice(first, last);
    // A second press on the selected formatted text toggles the same format off.
    if (first >= marker.length && value.slice(first - marker.length, first) === marker && value.slice(last, last + marker.length) === marker)
      return { value: value.slice(0, first - marker.length) + selected + value.slice(last + marker.length), start: first - marker.length, end: last - marker.length };
    return { value: value.slice(0, first) + marker + selected + marker + value.slice(last), start: first + marker.length, end: last + marker.length };
  }
  if (format === 'divider') {
    const start = first === 0 || value[first - 1] === '\n' ? first : value.indexOf('\n', last);
    const position = start < 0 ? value.length : start;
    const insertion = (position && value[position - 1] !== '\n' ? '\n' : '') + '---\n';
    return { value: value.slice(0, position) + insertion + value.slice(position), start: position + insertion.length, end: position + insertion.length };
  }
  const start = first <= 0 ? 0 : value.lastIndexOf('\n', first - 1) + 1;
  const following = value.indexOf('\n', last > first && value[last - 1] === '\n' ? last - 1 : last);
  const end = following < 0 ? value.length : following;
  const replacement = value.slice(start, end).split('\n').map((line, index) => {
    const prefix = format === 'heading' ? '# ' : format === 'subheading' ? '## ' : format === 'bullet' ? '- ' : format === 'quote' ? '> ' : format === 'paragraph' ? '' : String(index + 1) + '. ';
    return prefix + line.replace(/^(?:#{1,3} |[-+] |\d+\. |> )/, '');
  }).join('\n');
  return { value: value.slice(0, start) + replacement + value.slice(end), start, end: start + replacement.length };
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
        if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
        const key = event.key.toLowerCase();
        if (key === 'b' || key === 'i') { event.preventDefault(); format(key === 'b' ? 'bold' : 'italic'); }
      }}/>
    {showPreviewToggle && preview && <div className="tidy-prose-preview" role="region" aria-label="Prévia de formatação">
      <h5 className="font-label-medium color-text-lighter">Prévia</h5>
      {value.trim() ? <SheetProse value={value}/> : <p className="color-text-lighter">Sem texto.</p>}
    </div>}
  </div>;
}
