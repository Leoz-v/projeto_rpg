import { type KeyboardEvent, type ReactNode, type SyntheticEvent, useId, useRef, useState } from 'react';
import { sendIntent } from '../store/table';
import { DiceTray } from './DiceTray';
import { Icon } from './Icon';
import { createNativeDicePreferences } from '../dice/native/table-preferences';

import { parseChatInput } from './chat-command';
import { ChatMessage } from './ChatText';
import { applyProseFormat, proseShortcut, type ProseFormat } from './prose-format';

const tools: readonly { label: string; format: ProseFormat; face: ReactNode }[] = [
  { label: 'Negrito', format: 'bold', face: <b>N</b> },
  { label: 'Itálico', format: 'italic', face: <i>I</i> },
  { label: 'Código', format: 'code', face: <code>&lt;/&gt;</code> },
  { label: 'Citação', format: 'quote', face: <span className="quote-mark">“</span> },
  { label: 'Lista', format: 'bullet', face: <Icon name="list" /> },
];

const extraTools: readonly { label: string; format: ProseFormat; shortcut?: string }[] = [
  { label: 'Tachado', format: 'strike', shortcut: 'Ctrl+Shift+X' },
  { label: 'Título', format: 'heading', shortcut: 'Ctrl+Alt+1' },
  { label: 'Lista numerada', format: 'numbered', shortcut: 'Ctrl+Shift+7' },
  { label: 'Separador', format: 'divider' },
  { label: 'Tabela', format: 'table' },
  { label: 'Rolagem pública', format: 'roll' },
  { label: 'Rolagem secreta', format: 'secret-roll' },
  { label: 'Spoiler', format: 'spoiler' },
];

/** O rascunho muda a cada tecla sem renderizar o histórico de novo. */
export function ChatComposer({ campaignId, playerId }: { campaignId: string; playerId: string }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [preview, setPreview] = useState(false);
  const toolsId = useId();
  const toggle = useRef<HTMLButtonElement>(null);

  const format = (kind: ProseFormat) => {
    const field = box.current;
    if (!field) return;
    setMore(false);
    const next = applyProseFormat(input, field.selectionStart, field.selectionEnd, kind);
    field.setRangeText(next.value, 0, field.value.length);
    field.focus();
    field.setSelectionRange(next.start, next.end);
    setInput(next.value);
    setError(null);
  };

  const submit = async (event?: SyntheticEvent, quickRoll?: string): Promise<void> => {
    event?.preventDefault();
    if (busy) return;
    const command = parseChatInput(quickRoll ?? input);
    if (!command.ok) {
      setError(command.message);
      return;
    }
    setBusy(true);
    const intent = command.intent;
    const presentation = () => {
      const profile = createNativeDicePreferences(campaignId, playerId, localStorage);
      return { interactive: profile.getInteractive() };
    };
    const refused = await sendIntent(
      intent.kind === 'dice.tray_roll_start' ? { ...intent, data: { ...intent.data, ...presentation() } }
        : intent.kind === 'dice.roll' && intent.data.visibility === 'public'
          ? { ...intent, data: { ...intent.data, ...presentation() } } : intent,
    );
    setBusy(false);
    setError(refused);
    if (!refused && !quickRoll) setInput((draft) => draft === input ? '' : draft);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) return;
    const shortcut = proseShortcut(event);
    if (shortcut) {
      event.preventDefault();
      format(shortcut);
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <>
      <DiceTray busy={busy} onRoll={(command) => void submit(undefined, command)} />
      <form className="composer" onSubmit={(e) => void submit(e)}>
        {preview && input.trim() && <div className="chat-preview" aria-label="Prévia de formatação" role="region">
          <ChatMessage text={input.trim()} />
        </div>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <textarea
          ref={box}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setError(null);
          }}
          onKeyDown={onKeyDown}
          placeholder="Mensagem ou /r 2d6+3"
          rows={2}
          aria-label="Mensagem"
        />
        <div role="group" aria-label="Formatação" className="format-actions">
          {tools.map(({ label, format: kind, face }) => (
            <button key={kind} type="button" aria-label={label} title={label}
              onMouseDown={(event) => { event.preventDefault(); }} onClick={() => { format(kind); }}>
              {face}
            </button>
          ))}
          <div className="chat-more" onBlur={e => {
            if (!e.currentTarget.contains(e.relatedTarget)) setMore(false);
          }} onKeyDown={e => {
            if (e.key === 'Escape') { setMore(false); toggle.current?.focus(); }
            if (more && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
              e.preventDefault();
              const entries = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.chat-tools button'));
              const current = entries.findIndex(button => button === document.activeElement);
              const step = e.key === 'ArrowUp' ? -1 : 1;
              const index = current < 0 && step < 0 ? entries.length - 1 : (current + step + entries.length) % entries.length;
              entries[index]?.focus();
            }
          }}>
            <button type="button" ref={toggle} aria-controls={more ? toolsId : undefined} aria-expanded={more} data-preview={preview} aria-label="Mais opções de formatação"
              title="Mais opções de formatação" onClick={() => { setMore(!more); }}>{preview ? <i aria-hidden="true" className="fa-solid fa-eye" /> : '•••'}</button>
            {more && <div className="chat-tools" id={toolsId}>
              {extraTools.map(tool => <button type="button" key={tool.format} onClick={() => { format(tool.format); }}>
                {tool.label}{tool.shortcut && <kbd>{tool.shortcut}</kbd>}
              </button>)}
              <button type="button" aria-pressed={preview} onClick={() => {
                setPreview(!preview); setMore(false); box.current?.focus();
              }}>{preview ? 'Ocultar prévia' : 'Mostrar prévia'}</button>
            </div>}
          </div>
        </div>
        <button type="submit" disabled={busy || !input.trim()} aria-label="Enviar" title="Enviar (Enter)">
          <Icon name="paper-plane" />
        </button>
      </form>
    </>
  );
}
