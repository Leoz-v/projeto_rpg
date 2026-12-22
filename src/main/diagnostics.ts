import { appendFileSync, readFileSync, renameSync, statSync } from 'node:fs';

/**
 * Registro local de erros (nota 0272). Nada sai deste computador sozinho: o
 * texto só vai para a área de transferência quando a pessoa pede.
 */

const MAX_FILE_BYTES = 256 * 1024;
const MAX_ENTRY_CHARS = 4_000;
/** Cabe numa issue do GitHub (65.536), com folga para o relato. */
const MAX_REPORT_CHARS = 40_000;

/** O erro com a pilha e a causa, para o registro (nunca para a tela). */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = 'code' in error && typeof error.code === 'string' ? ` [${error.code}]` : '';
  const cause = error.cause === undefined ? '' : `\ncausa: ${describeError(error.cause)}`;
  return `${error.stack ?? `${error.name}: ${error.message}`}${code}${cause}`;
}

/** Tira o que identifica a pessoa ou dá acesso à mesa: usuário do sistema, endereços de rede e chaves. */
export function redact(text: string): string {
  return text
    .replace(/([\\/](?:Users|home)(?:\\+|\/+))[^\\/\r\n]+/gi, '$1<usuário>')
    .replace(/-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g, '<chave>')
    // Chaves Ed25519 em hexadecimal, como `identity.ts` as guarda (PKCS#8 e SPKI).
    .replace(/\b(?:302e0201|302a3005)[0-9a-f]+/gi, '<chave>')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>')
    .replace(/\b(?:[0-9a-f]{1,4}:){3,}[0-9a-f:]*/gi, '<ip>')
    .replace(/[\w.-]+\.ts\.net\b/gi, '<host>');
}

export class ErrorLog {
  private last = '';
  private repeats = 0;

  constructor(private readonly file: string, private readonly now: () => Date = () => new Date()) {}

  /** Nunca lança: um disco cheio não pode virar outro erro. */
  record(source: string, detail: string): void {
    const text = redact(`[${source}] ${detail}`).slice(0, MAX_ENTRY_CHARS);
    if (text === this.last) {
      this.repeats++;
      return;
    }
    this.flushRepeats();
    this.last = text;
    this.append(`${this.now().toISOString()} ${text}\n`);
  }

  /** O cabeçalho e o fim do registro, inclusive o de sessões anteriores. */
  report(header: Readonly<Record<string, string | number>>): string {
    this.flushRepeats();
    const log = (this.read(`${this.file}.old`) + this.read(this.file)).trim();
    const recent = log.length > MAX_REPORT_CHARS ? `[…]\n${log.slice(-MAX_REPORT_CHARS)}` : log;
    const lines = Object.entries(header).map(([name, value]) => `${name}: ${value}`);
    return `${redact(lines.join('\n'))}\n\nErros registrados:\n${recent || 'nenhum'}\n`;
  }

  private flushRepeats(): void {
    if (this.repeats > 0) this.append(`${this.now().toISOString()} (o erro anterior se repetiu ${this.repeats}×)\n`);
    this.repeats = 0;
    this.last = '';
  }

  private append(line: string): void {
    try {
      if ((statSync(this.file, { throwIfNoEntry: false })?.size ?? 0) > MAX_FILE_BYTES) renameSync(this.file, `${this.file}.old`);
      appendFileSync(this.file, line);
    } catch {
      // Sem onde gravar: o erro original já foi ao console.
    }
  }

  private read(file: string): string {
    try {
      return readFileSync(file, 'utf8');
    } catch {
      return '';
    }
  }
}

/** Tudo o que o processo main já escrevia com `console.error` e `console.warn` passa a ficar registrado. */
export function captureConsole(log: ErrorLog, target: Pick<Console, 'error' | 'warn'> = console): void {
  for (const level of ['error', 'warn'] as const) {
    const original = target[level].bind(target);
    target[level] = (...parts: unknown[]) => {
      original(...parts);
      log.record('main', parts.map(describeError).join(' '));
    };
  }
}
