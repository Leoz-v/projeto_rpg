// Traduz um erro da tela minificada (nota 0266) para arquivo, linha e nome originais.
// Uso: node scripts/resolve-stack.mjs <pasta com os .map> < erro.txt
// Os mapas estão em `sourcemaps-<versão>-<sistema>.tar.gz`, na release do GitHub.
import { existsSync, readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('Uso: node scripts/resolve-stack.mjs <pasta com os .map> < erro.txt');
  process.exit(1);
}

const maps = new Map();
function mapOf(file) {
  if (!maps.has(file)) {
    const path = join(dir, `${file}.map`);
    maps.set(file, existsSync(path) ? new SourceMap(JSON.parse(readFileSync(path, 'utf8'))) : undefined);
  }
  return maps.get(file);
}

const text = readFileSync(0, 'utf8');
console.log(text.replace(/([\w.-]+\.js):(\d+):(\d+)/g, (position, file, line, column) => {
  // As posições do erro começam em 1; as do mapa, em 0.
  const entry = mapOf(file)?.findEntry(Number(line) - 1, Number(column) - 1);
  if (!entry?.originalSource) return position;
  const source = entry.originalSource.replace(/^(\.\.\/)+/, '');
  return `${position} → ${source}:${entry.originalLine + 1}:${entry.originalColumn + 1}${entry.name ? ` (${entry.name})` : ''}`;
}));
