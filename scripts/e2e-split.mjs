// Divide os testes de ponta a ponta entre as máquinas da CI (nota 0381).
//
//   node scripts/e2e-split.mjs           todos os testes
//   node scripts/e2e-split.mjs <base>    nenhum, se desde <base> só mudou documentação
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MACHINES = 12;

const isDocs = (file) => /\.md$/.test(file) || /^(docs|design)\//.test(file) || /^(LICENSE|NOTICE)$/.test(file);

export const needsE2e = (files) => files.length === 0 || !files.every(isDocs);

/** A linha seleciona o teste no Playwright. O título associa tempos mesmo após mover o teste. */
export function allTests(directory = 'e2e') {
  const tests = [];
  for (const name of readdirSync(directory).filter(file => /^[\w-]+\.spec\.ts$/.test(file)).sort()) {
    const file = join(directory, name);
    const lines = readFileSync(file, 'utf8').split('\n');
    for (const [index, line] of lines.entries()) {
      if (!line.startsWith('test(')) continue;
      // O Playwright entrega o título já interpretado ao repórter.
      const title = /^test\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1\s*,/.exec(line)?.[2]
        .replace(/\\(['"\\])/g, '$1');
      if (!title) throw new Error('Título de teste inválido em ' + file + ':' + (index + 1));
      tests.push({ selector: 'e2e/' + name + ':' + (index + 1), key: name + '/' + title });
    }
  }
  return tests;
}

export function readTimings(directory) {
  const timings = new Map();
  if (!existsSync(directory)) return timings;
  for (const file of readdirSync(directory).filter(name => /^timings-\d+\.json$/.test(name))) {
    try {
      const values = JSON.parse(readFileSync(join(directory, file), 'utf8'));
      for (const [key, ms] of Object.entries(values)) {
        if (Number.isFinite(ms) && ms > 0) timings.set(key, ms);
      }
    } catch {
      console.warn('Tempos indisponíveis em ' + file);
    }
  }
  return timings;
}

/** Aloca os casos mais longos primeiro. Sem histórico os pesos iguais reproduzem a divisão circular. */
export function split(tests, machines = MACHINES, timings = new Map()) {
  const known = tests.flatMap(test => timings.has(test.key) ? [timings.get(test.key)] : []).sort((a, b) => a - b);
  const fallback = known[Math.floor(known.length / 2)] ?? 1;
  const weight = test => timings.get(test.key) ?? fallback;
  // Uma só instalação do Openbox para os testes nativos de janela.
  const windows = tests.filter(test => test.selector.startsWith('e2e/display-window.spec.ts:'));
  const groups = tests.filter(test => !windows.includes(test)).map(test => ({ tests: [test.selector], total: weight(test) }));
  if (windows.length) {
    groups.push({ tests: windows.map(test => test.selector), total: windows.reduce((sum, test) => sum + weight(test), 0) });
  }
  const parts = Array.from({ length: Math.min(machines, groups.length) }, () => ({ tests: [], total: 0 }));
  for (const group of groups.sort((a, b) => b.total - a.total)) {
    const lightest = parts.reduce((best, part) => part.total < best.total ? part : best);
    lightest.tests.push(...group.tests);
    lightest.total += group.total;
  }
  return parts.map(part => part.tests);
}

function main(base) {
  const files = base === undefined ? [] : execFileSync('git', ['diff', '--name-only', '--no-renames', base, 'HEAD'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const required = needsE2e(files);
  const tests = required ? allTests() : [];
  if (required && tests.length === 0) throw new Error('Nenhum teste de ponta a ponta encontrado');
  const timings = readTimings('e2e-timings');
  const parts = split(tests, MACHINES, timings);
  console.log(tests.filter(test => timings.has(test.key)).length + ' testes com duração conhecida');
  const machines = parts.map((tests, i) => ({ name: `${i + 1}/${parts.length}`, tests: tests.join(' ') }));
  console.log(`${parts.flat().length} testes em ${parts.length} máquinas`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `machines=${JSON.stringify(machines)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv[2]);
