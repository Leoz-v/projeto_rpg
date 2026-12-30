// Typecheck, lint e testes ligados ao que mudou em relação à main, com saída curta:
// uma linha por verificação e, só nas que falham, o fim da saída (nota 0386).
// Uso: pnpm check:changed. Não substitui a CI, que confere tudo.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TAIL_LINES = 80;
/** Acima disso, a lista não cabe na linha de comando do Windows e quase tudo roda mesmo. */
const MAX_FILES = 150;
const CONFIG = /^(package\.json|pnpm-lock\.yaml|vitest\.config\.mts|tsconfig[^/]*\.json|packages\/[^/]+\/(package\.json|tsconfig\.json|vitest\.config\.ts))$/;

/** Separa os arquivos alterados por verificação. */
export function select(files) {
  const lint = files.filter(file => /\.(ts|tsx|mts|mjs|js)$/.test(file));
  const related = files.filter(file => /^(src|packages|scripts)\/.+\.(ts|tsx|mts|mjs|js|json|css)$/.test(file));
  const all = files.some(file => CONFIG.test(file)) || related.length > MAX_FILES;
  return {
    typecheck: files.some(file => /\.(ts|tsx|mts|json)$/.test(file)),
    lint: lint.length > MAX_FILES || files.includes('eslint.config.mjs') ? 'all' : lint,
    tests: all ? 'all' : related,
    e2e: files.filter(file => /^e2e\/.+\.spec\.ts$/.test(file)),
  };
}

export function tail(output, max = TAIL_LINES) {
  // eslint-disable-next-line no-control-regex -- remove as cores do terminal
  const clean = output.replace(/\u001b\[[0-9;]*m/g, '').trimEnd().split('\n');
  return clean.length <= max ? clean.join('\n') : `(… ${clean.length - max} linhas antes)\n${clean.slice(-max).join('\n')}`;
}

function changedFiles() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const names = text => text.split('\0').filter(Boolean);
  const base = git('merge-base', 'origin/main', 'HEAD').trim();
  return [...new Set([
    ...names(git('diff', '--name-only', '-z', base)),
    ...names(git('ls-files', '--others', '--exclude-standard', '-z')),
  ])].filter(file => existsSync(file)).sort();
}

async function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  process.chdir(root);
  const require = createRequire(import.meta.url);
  const bin = (name, path) => join(dirname(require.resolve(`${name}/package.json`)), path);
  const logs = join('node_modules', '.cache', 'check-changed');
  mkdirSync(logs, { recursive: true });

  const files = changedFiles();
  const plan = select(files);
  let failed = false;

  const check = (name, args) => new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NODE_NO_WARNINGS: '1' },
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('error', (error) => { output += String(error); });
    child.on('close', (code) => {
      const seconds = Math.round((Date.now() - started) / 1000);
      if (code === 0) console.log(`ok     ${name} (${seconds} s)`);
      else {
        failed = true;
        const log = join(logs, `${name}.log`);
        writeFileSync(log, output);
        console.log(`FALHOU ${name} (${seconds} s), saída inteira em ${log}\n${tail(output)}\n`);
      }
      resolve();
    });
  });

  console.log(`${files.length} arquivos alterados em relação à main.`);
  const first = [];
  if (plan.typecheck) first.push(check('typecheck', ['scripts/typecheck.mjs']));
  if (plan.lint === 'all') first.push(check('lint', ['scripts/lint.mjs', '--cache']));
  else if (plan.lint.length > 0) {
    first.push(check('lint', ['--max-old-space-size=4096', bin('eslint', 'bin/eslint.js'), '--no-warn-ignored', ...plan.lint]));
  }
  await Promise.all(first);
  // Os testes vêm depois, para não disputar memória com o typecheck e o lint.
  const vitest = bin('vitest', 'vitest.mjs');
  if (plan.tests === 'all') await check('testes', [vitest, 'run', '--reporter=agent']);
  else if (plan.tests.length > 0) await check('testes', [vitest, 'related', '--run', '--passWithNoTests', '--reporter=agent', ...plan.tests]);
  if (plan.e2e.length > 0) console.log(`Não rodei os testes de ponta a ponta alterados: ${plan.e2e.join(', ')}`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
