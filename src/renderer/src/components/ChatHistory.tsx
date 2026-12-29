import { useVirtualizer } from '@tanstack/react-virtual';
import { Component, createRef, type ReactElement, type ReactNode, type RefObject } from 'react';
import type { ChatEntry } from '../../../shared/protocol';
import { Icon } from './Icon';

interface HistoryProps {
  visible: boolean;
  lastId: string | undefined;
  children: ReactNode;
  messages: ChatEntry[];
  renderEntry: (entry: ChatEntry) => ReactNode;
  pending: ReactElement[];
  older: ReactNode;
}

function VirtualLog({ log, messages, pending, older, renderEntry, children, onScroll }: HistoryProps & {
  log: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
}) {
  // O botão fica no espaço inicial, fora dos itens. Assim, mesmo em scrollTop=0,
  // a âncora é a primeira mensagem, inclusive ao carregar a última página.
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual owns mutable row measurements; React Compiler must leave this component unoptimized.
  const rows = useVirtualizer<HTMLDivElement, HTMLOListElement>({
    count: messages.length + pending.length,
    getScrollElement: () => log.current,
    getItemKey: (index) => messages[index]?.id ?? pending[index - messages.length]?.key ?? index,
    estimateSize: () => 120,
    overscan: 8,
    anchorTo: 'end',
    paddingStart: older ? 74 : 18,
    paddingEnd: 18,
    gap: 16,
  });

  return (
    <div className="log" ref={log} onScroll={onScroll}>
      {children}
      <div className="chat-rows" role="list" style={{ height: rows.getTotalSize() }}>
        {older && <div className="chat-older">{older}</div>}
        {rows.getVirtualItems().map((row) => {
          const entry = messages[row.index];
          return (
            <ol role="presentation" key={row.key} data-index={row.index} data-entry-id={entry?.id} ref={rows.measureElement}
              style={{ transform: `translateY(${row.start}px)` }}>
              {entry ? renderEntry(entry) : pending[row.index - messages.length]}
            </ol>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Mede antes de inserir as mensagens. O evento de rolagem pode chegar depois
 * da próxima jogada, e expandir uma descrição nem sempre dispara esse evento.
 */
export class ChatHistory extends Component<HistoryProps, { unread: boolean }, boolean> {
  override state = { unread: false };
  private readonly log = createRef<HTMLDivElement>();

  private atEnd() {
    const el = this.log.current;
    return !el || el.scrollHeight - el.clientHeight - el.scrollTop <= 32;
  }

  private readonly jump = () => {
    const el = this.log.current;
    if (el) el.scrollTop = el.scrollHeight;
    if (this.state.unread) this.setState({ unread: false });
  };

  override componentDidMount() {
    this.jump();
  }

  override getSnapshotBeforeUpdate() {
    return this.atEnd();
  }

  override componentDidUpdate(previous: HistoryProps, _state: { unread: boolean }, wasAtEnd: boolean) {
    if (!this.props.visible) return;
    if (!previous.visible) this.jump();
    else if (previous.lastId !== this.props.lastId) {
      if (wasAtEnd) this.jump();
      else if (!this.state.unread) this.setState({ unread: true });
    }
  }

  override render() {
    return (
      <>
        <VirtualLog {...this.props} log={this.log} onScroll={() => {
          if (this.state.unread && this.atEnd()) this.setState({ unread: false });
        }} />
        {this.state.unread && (
          <button type="button" className="jump-to-chat" onClick={this.jump}>
            Novas mensagens <Icon name="arrow-right" />
          </button>
        )}
      </>
    );
  }
}
