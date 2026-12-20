import { type SyntheticEvent, type KeyboardEvent, useRef, useState } from 'react';
import { sendIntent } from '../store/table';
import { DiceTray } from './DiceTray';
import { Icon } from './Icon';
import { createNativeDicePreferences } from '../dice/native/table-preferences';

import { parseChatInput } from './chat-command';

const tools = [
  { label: 'Negrito', mark: '**', face: <b>N</b> },
  { label: 'Itálico', mark: '*', face: <i>I</i> },
  { label: 'Código', mark: '`', face: <code>&lt;/&gt;</code> },
  { label: 'Citação', mark: '> ', face: <span className="quote-mark">“</span> },
  { label: 'Lista', mark: '- ', face: <Icon name="list" /> },
];

/** O rascunho muda a cada tecla sem renderizar o histórico de novo. */
export function ChatComposer({ campaignId, playerId }: { campaignId: string; playerId: string }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const format = (mark: string) => {
    const field = box.current;
    if (!field) return;
    const block = mark.endsWith(' ');
    const start = block ? input.slice(0, field.selectionStart).lastIndexOf('\n') + 1 : field.selectionStart;
    const end = field.selectionEnd;
    const selection = input.slice(start, end);
    const lines = selection.split('\n');
    const before = input.slice(0, start);
    const after = input.slice(end);
    const boldOnly = mark === '*' && before.endsWith('**') && !before.endsWith('***');
    const undo = block ? lines.every((line) => line.startsWith(mark))
      : !boldOnly && before.endsWith(mark) && after.startsWith(mark);
    const replacement = block
      ? lines.map((line) => undo ? line.slice(mark.length) : mark + line).join('\n')
      : undo ? selection.replaceAll(mark + '\n' + mark, '\n')
        : mark + lines.join(mark + '\n' + mark) + mark;
    const trim = !block && undo ? mark.length : 0;
    const inset = !block && !undo ? mark.length : 0;
    field.setRangeText(replacement, start - trim, end + trim);
    field.focus();
    field.setSelectionRange(start - trim + inset, start - trim + replacement.length - inset);
    if (block && start === end) field.setSelectionRange(start + replacement.length, start + replacement.length);
    setInput(field.value);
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
      return { interactive: profile.getInteractive(), ...(profile.getAutoSpawn() ? { autoSpawn: true as const } : {}) };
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
    if ((event.ctrlKey || event.metaKey) && !event.altKey && ['b', 'i'].includes(event.key.toLowerCase())) {
      event.preventDefault();
      format(event.key.toLowerCase() === 'b' ? '**' : '*');
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <>
      <DiceTray busy={busy} onRoll={(command) => void submit(undefined, command)} />
      <form className="composer" onSubmit={(e) => void submit(e)}>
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
          {tools.map(({ label, mark, face }) => (
            <button key={mark} type="button" aria-label={label} title={label}
              onMouseDown={(event) => { event.preventDefault(); }} onClick={() => { format(mark); }}>
              {face}
            </button>
          ))}
        </div>
        <button type="submit" disabled={busy || !input.trim()} aria-label="Enviar" title="Enviar (Enter)">
          <Icon name="paper-plane" />
        </button>
      </form>
    </>
  );
}
