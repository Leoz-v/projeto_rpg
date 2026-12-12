import type { SessionState } from '../../../shared/protocol';
import { Icon } from './Icon';

interface Author { name: string; tone: string; initials: string }

// A lista inclui quem se desconectou. Um novo jogador ocupa a próxima cor da mesa.
export function chatAuthors(players: SessionState['players']) {
  let seat = 0;
  const authors = new Map<string, Author>();
  for (const [id, player] of Object.entries(players)) {
    const name = player.displayName;
    const words = name.trim().split(/\s+/u);
    const initials = [words[0], ...(words.length > 1 ? [words.at(-1)] : [])]
      .map((word) => Array.from(word ?? '')[0]).join('').toLocaleUpperCase('pt-BR');
    authors.set(id, { name, initials, tone: player.role === 'gm' ? 'gm' : String(seat++ % 8) });
  }
  return authors;
}

const clock = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function ChatAuthor({ author, at, self }: {
  author: Author | undefined;
  at: number;
  self: boolean;
}) {
  const date = new Date(at);
  const gm = author?.tone === 'gm';
  return (
    <header className="chat-author" data-tone={author?.tone}>
      <span className="author-seal" aria-hidden="true">{gm ? <Icon name="crown" /> : author?.initials || '?'}</span>
      <strong>{author?.name ?? 'Desconhecido'}</strong>
      {gm && author.name.toLocaleLowerCase('pt-BR') !== 'mestre' && <small>Mestre</small>}
      {self && <small>você</small>}
      {Number.isFinite(date.getTime()) && <time dateTime={date.toISOString()}>{clock.format(date)}</time>}
    </header>
  );
}
