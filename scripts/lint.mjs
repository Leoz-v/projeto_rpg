// Cada processo libera os programas TypeScript antes do próximo grupo.
// Os mesmos arquivos, regras e configuração são conferidos em ambos os modos.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const eslint = fileURLToPath(new URL('../node_modules/eslint/bin/eslint.js', import.meta.url));
const cached = process.argv.includes('--cache');
const projects = [
  ['engine', ['packages']],
  ['main', ['src/main', 'src/preload', 'src/shared']],
  ['web', ['src/renderer']],
  ['other', ['.', '--ignore-pattern', 'packages/**', '--ignore-pattern', 'src/main/**',
    '--ignore-pattern', 'src/preload/**', '--ignore-pattern', 'src/shared/**', '--ignore-pattern', 'src/renderer/**']],
];

let failed = false;
for (const [name, paths] of projects) {
  console.log('Lint: ' + name);
  const cacheArgs = cached ? ['--cache', '--cache-strategy', 'content',
    '--cache-location', 'node_modules/.cache/eslint/' + name + '.cache'] : [];
  const result = spawnSync(process.execPath, ['--max-old-space-size=4096', eslint, ...cacheArgs, ...paths], {
    stdio: 'inherit',
  });
  if (result.error) console.error(result.error);
  if (result.status !== 0) failed = true;
}
if (failed) process.exitCode = 1;
