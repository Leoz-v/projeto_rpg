// Divide os testes de ponta a ponta entre as máquinas da CI (nota 0269).
//
//   node scripts/e2e-split.mjs           todos os testes
//   node scripts/e2e-split.mjs <base>    nenhum, se desde <base> só mudou documentação
import { execFileSync } from 'node:child_process';
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MACHINES = 12;

const isDocs = (file) => /\.md$/.test(file) || /^(docs|design)\//.test(file) || /^(LICENSE|NOTICE)$/.test(file);

export const needsE2e = (files) => files.length === 0 || !files.every(isDocs);

/** `e2e/map.spec.ts:16`, um por teste. */
export const allTests = () =>
  readdirSync('e2e').filter((name) => /^[\w-]+\.spec\.ts$/.test(name)).sort().flatMap((name) =>
    readFileSync(`e2e/${name}`, 'utf8').split('\n').flatMap((line, i) => (/^test\(/.test(line) ? [`e2e/${name}:${i + 1}`] : [])));

/** Um teste para cada máquina por vez: os demorados de um mesmo arquivo se espalham. */
export const split = (tests, machines = MACHINES) =>
  Array.from({ length: Math.min(machines, tests.length) }, (_, i) => tests.filter((_, index) => index % machines === i));

function main(base) {
  const files = base === undefined ? [] : execFileSync('git', ['diff', '--name-only', '--no-renames', base, 'HEAD'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const parts = needsE2e(files) ? split(allTests()) : [];
  const machines = parts.map((tests, i) => ({ name: `${i + 1}/${parts.length}`, tests: tests.join(' ') }));
  console.log(`${parts.flat().length} testes em ${parts.length} máquinas`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `machines=${JSON.stringify(machines)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv[2]);
