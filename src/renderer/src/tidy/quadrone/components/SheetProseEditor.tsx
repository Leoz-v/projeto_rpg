import { useRef, type TextareaHTMLAttributes } from 'react';

type Format = 'bold' | 'italic' | 'heading' | 'bullet' | 'numbered';
const buttons: { format: Format; label: string; icon: string }[] = [
  { format: 'bold', label: 'Negrito', icon: 'fa-bold' },
  { format: 'italic', label: 'Itálico', icon: 'fa-italic' },
  { format: 'heading', label: 'Título', icon: 'fa-heading' },
  { format: 'bullet', label: 'Lista com marcadores', icon: 'fa-list-ul' },
  { format: 'numbered', label: 'Lista numerada', icon: 'fa-list-ol' },
];

export function formatProse(value: string, first: number, last: number, format: Format) {
  if (format === 'bold' || format === 'italic') {
    const marker = format === 'bold' ? '**' : '*';
    return { value: value.slice(0, first) + marker + value.slice(first, last) + marker + value.slice(last), start: first + marker.length, end: last + marker.length };
  }
  const start = first <= 0 ? 0 : value.lastIndexOf('\n', first - 1) + 1;
  const following = value.indexOf('\n', last);
  const end = following < 0 ? value.length : following;
  const replacement = value.slice(start, end).split('\n').map((line, index) => {
    const prefix = format === 'heading' ? '# ' : format === 'bullet' ? '- ' : String(index + 1) + '. ';
    return prefix + line.replace(/^(?:#{1,3} |[-+] |\d+\. )/, '');
  }).join('\n');
  return { value: value.slice(0, start) + replacement + value.slice(end), start, end: start + replacement.length };
}

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & { value: string; onValueChange: (value: string) => void };
/** Controlled textarea: one reusable formatting toolbar, no hidden HTML state. */
export function SheetProseEditor({ value, onValueChange, disabled, maxLength, ...props }: Props) {
  const input = useRef<HTMLTextAreaElement>(null);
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
    </div>
    <textarea {...props} ref={input} value={value} disabled={disabled} maxLength={maxLength} onChange={event => onValueChange(event.target.value)}/>
  </div>;
}
