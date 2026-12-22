import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { captureConsole, describeError, ErrorLog, redact } from './diagnostics';
import { generateIdentityPrivateKey, identityPublicKey } from './identity';

let dir: string;
let file: string;
const at = () => new Date('2026-12-21T12:34:56.000Z');
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'vtt-log-')); file = join(dir, 'errors.log'); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

it('removes the system user, network addresses and identity keys', () => {
  const key = generateIdentityPrivateKey();
  const text = redact([
    String.raw`ENOENT C:\Users\Fulana de Tal\AppData\x.db`, String.raw`"C:\\Users\\Fulana\\y"`,
    'file:///C:/Users/Fulana%20Tal/app.js:10:5', '/home/fulana/.config/x',
    'connect ECONNREFUSED 100.64.0.7:7777', 'fd7a:115c:a1e0::1', 'mesa.tail1234.ts.net', key, identityPublicKey(key),
  ].join('\n'));
  expect(text).not.toMatch(/fulana|100\.64|fd7a|tail1234/i);
  expect(text).not.toContain(key);
  expect(text).not.toContain(identityPublicKey(key));
  expect(text).toContain('x.db');
  expect(text).toContain('app.js:10:5');
  expect(redact('às 12:34:56, imagem abcdef123456…')).toBe('às 12:34:56, imagem abcdef123456…');
});

it('keeps the stack, code and cause of an error', () => {
  const cause = Object.assign(new Error('recusada'), { code: 'ECONNREFUSED' });
  const text = describeError(new Error('sem Host', { cause }));
  expect(text).toMatch(/sem Host[\s\S]+diagnostics\.test[\s\S]+causa: Error: recusada[\s\S]+\[ECONNREFUSED\]/);
});

it('reports the header and the errors, folding repeats', () => {
  const log = new ErrorLog(file, at);
  expect(log.report({ App: '1.0.0' })).toBe('App: 1.0.0\n\nErros registrados:\nnenhum\n');
  for (let i = 0; i < 4; i++) log.record('tela', 'falhou');
  log.record('mesa', 'outro');
  expect(log.report({ App: '1.0.0' })).toBe(
    'App: 1.0.0\n\nErros registrados:\n2026-12-21T12:34:56.000Z [tela] falhou\n2026-12-21T12:34:56.000Z (o erro anterior se repetiu 3×)\n2026-12-21T12:34:56.000Z [mesa] outro\n');
  // Outra abertura do programa continua o mesmo registro.
  expect(new ErrorLog(file, at).report({})).toContain('[mesa] outro');
});

it('bounds the file and the report', () => {
  const log = new ErrorLog(file, at);
  for (let i = 0; i < 200; i++) log.record('tela', `${i} ${'x'.repeat(5_000)}`);
  expect(statSync(file).size).toBeLessThan(300 * 1024);
  expect(statSync(`${file}.old`).size).toBeLessThan(300 * 1024);
  const report = log.report({});
  expect(report.length).toBeLessThan(41_000);
  expect(report).toContain('199 x');
});

it('never throws when the disk refuses the file', () => {
  const log = new ErrorLog(join(dir, 'missing', 'errors.log'));
  expect(() => { log.record('main', 'x'); }).not.toThrow();
});

it('records what the main process writes to the console and still prints it', () => {
  const target = { error: vi.fn(), warn: vi.fn() };
  const { error } = target;
  captureConsole(new ErrorLog(file, at), target);
  target.error('[ipc x]', new Error('quebrou'));
  expect(error).toHaveBeenCalledOnce();
  expect(readFileSync(file, 'utf8')).toMatch(/\[main\] \[ipc x\] Error: quebrou\n\s+at /);
});
