import { Component, createRef, type ReactNode } from 'react';
import { Icon } from './Icon';

interface HistoryProps {
  visible: boolean;
  lastId: string | undefined;
  children: ReactNode;
}

/**
 * Mede antes de inserir as mensagens. O evento de rolagem pode chegar depois
 * da próxima jogada, e expandir uma descrição nem sempre dispara esse evento.
 */
export class ChatHistory extends Component<HistoryProps, { unread: boolean }, boolean> {
  override state = { unread: false };
  private readonly log = createRef<HTMLOListElement>();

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
        <ol className="log" ref={this.log} onScroll={() => {
          if (this.state.unread && this.atEnd()) this.setState({ unread: false });
        }}>
          {this.props.children}
        </ol>
        {this.state.unread && (
          <button type="button" className="jump-to-chat" onClick={this.jump}>
            Novas mensagens <Icon name="arrow-right" />
          </button>
        )}
      </>
    );
  }
}
