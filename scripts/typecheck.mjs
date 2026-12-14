// Typecheck dos quatro projetos TypeScript em paralelo (nota 0249): eles não
// dependem uns dos outros. A saída de cada um sai inteira, sem se misturar.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const projects = ['tsconfig.node.json', 'tsconfig.web.json', 'tsconfig.e2e.json', 'packages/rules-engine/tsconfig.json'];

function check(project) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [tsc, '-p', project, '--noEmit', '--pretty'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('close', (code) => { resolve({ project, code: code ?? 1, output }); });
  });
}

const results = await Promise.all(projects.map(check));
for (const { project, code, output } of results) {
  if (code === 0) continue;
  process.stderr.write(`\n✖ ${project}\n${output}`);
}
const failed = results.filter((r) => r.code !== 0);
if (failed.length > 0) {
  process.stderr.write(`\nTypecheck falhou em ${failed.length} de ${projects.length} projetos.\n`);
  process.exit(1);
}
console.log(`Typecheck ok: ${projects.join(', ')}`);
