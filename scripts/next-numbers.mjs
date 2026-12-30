// Próximos números livres (nota de decisão e PROTOCOL_VERSION), contando a main e
// os PRs abertos, para não colidir com o trabalho dos colegas (nota 0386).
// Uso: pnpm next-numbers
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const NOTE = /^docs\/decisions\/(\d{4})-.+\.md$/;
const DB_FILE = /^src\/main\/db\/(app-db|campaign-db|studio-library)\.ts$/;

/** Número da nota -> arquivos com esse número. */
export function notesOf(files) {
  const notes = new Map();
  for (const file of files) {
    const id = NOTE.exec(file)?.[1];
    if (id) notes.set(Number(id), [...(notes.get(Number(id)) ?? []), file]);
  }
  return notes;
}

export function protocolOf(source) {
  const version = /PROTOCOL_VERSION = (\d+)/.exec(source)?.[1];
  if (!version) throw new Error('PROTOCOL_VERSION não encontrada em src/shared/versions.ts.');
  return Number(version);
}

/** O que cada PR ou branch reserva além da main, e o próximo número livre. */
export function plan(main, others) {
  const mainFiles = new Set(main.files);
  const reserved = others.map(other => ({
    label: other.label,
    notes: [...notesOf(other.files.filter(file => !mainFiles.has(file))).keys()].sort((a, b) => a - b),
    protocol: other.protocol > main.protocol ? other.protocol : undefined,
    migrations: other.changed.filter(file => DB_FILE.test(file)),
  }));
  return {
    note: Math.max(0, ...notesOf(main.files).keys(), ...reserved.flatMap(r => r.notes)) + 1,
    protocol: Math.max(main.protocol, ...reserved.map(r => r.protocol ?? 0)) + 1,
    reserved: reserved.filter(r => r.notes.length > 0 || r.protocol !== undefined || r.migrations.length > 0),
  };
}

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const lines = text => text.split('\n').filter(Boolean);
const pad = note => String(note).padStart(4, '0');

function snapshot(ref, label) {
  return {
    label,
    files: lines(run('git', ['ls-tree', '-r', '--name-only', ref, 'docs/decisions/'])),
    protocol: protocolOf(run('git', ['show', `${ref}:src/shared/versions.ts`])),
    changed: ref === 'origin/main' ? [] : lines(run('git', ['diff', '--name-only', `origin/main...${ref}`])),
  };
}

function openPullRequests(branch) {
  let list;
  try {
    list = JSON.parse(run('gh', ['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,title,headRefName']));
  } catch {
    console.warn('Aviso: não consegui listar os PRs pelo gh (instalado e com login?). Só a main foi conferida.\n');
    return [];
  }
  const others = list.filter(pr => pr.headRefName !== branch);
  if (others.length === 0) return [];
  // As referências ficam fora das branches locais e são atualizadas a cada uso.
  run('git', ['fetch', '--quiet', 'origin', ...others.map(pr => `+refs/pull/${pr.number}/head:refs/next-numbers/${pr.number}`)]);
  return others.map(pr => snapshot(`refs/next-numbers/${pr.number}`, `#${pr.number} ${pr.title}`));
}

function main() {
  run('git', ['fetch', '--quiet', 'origin', 'main:refs/remotes/origin/main']);
  const branch = run('git', ['branch', '--show-current']).trim();
  const base = snapshot('origin/main', 'main');
  const { note, protocol, reserved } = plan(base, openPullRequests(branch));
  console.log(`Próxima nota:     ${pad(note)}`);
  console.log(`Próximo protocolo: ${protocol} (main: ${base.protocol})`);
  console.log('Migração nova:    sempre no fim da lista em src/main/db/');
  if (reserved.length === 0) return;
  console.log('\nReservado em PRs abertos:');
  for (const r of reserved) {
    const parts = [
      r.notes.length > 0 && `nota ${r.notes.map(pad).join(', ')}`,
      r.protocol !== undefined && `protocolo ${r.protocol}`,
      r.migrations.length > 0 && `mexe em ${r.migrations.join(', ')}`,
    ].filter(Boolean);
    console.log(`  ${r.label}: ${parts.join('; ')}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
