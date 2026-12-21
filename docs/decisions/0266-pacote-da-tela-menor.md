# 0266 — Pacote da tela sem o compêndio e minificado

## Contexto

O código da tela tinha 9,3 MB num arquivo só. Dois motivos:

- Cinco arquivos importavam valores de `rules-engine`, e não de um subcaminho. Isso trazia o compêndio inteiro do SRD (~2 MB de JSON), que fica no processo main (nota 0022).
- O electron-vite não minifica por padrão.

## Decisão

- Novos subcaminhos `rules-engine/containers`, `rules-engine/conditions` e `rules-engine/feature-uses`; a tela e `src/shared/` importam valores só de subcaminhos. `import type` de `rules-engine` continua permitido, porque some no build.
- `src/main/renderer-bundle.test.ts` monta o pacote da tela em memória e falha se um dado do compêndio entrar nele, inclusive por import indireto. As tabelas de encontros e de viagem, pequenas e usadas pela tela, são a exceção.
- `minify: true` só no renderer. O main e o preload continuam legíveis nos registros de erro.
- Source maps da tela (`sourcemap: 'hidden'`): o `electron-builder.yml` já os exclui do instalador, e o `release.yml` envia um `sourcemaps-<versão>-<sistema>.tar.gz` à release. `node scripts/resolve-stack.mjs <pasta dos mapas>` traduz um erro relatado para arquivo, linha e nome originais.
- `@keyframes asset-thumb-shimmer` saiu de dentro do bloco do editor 3D. Aninhado, era inválido: a animação das miniaturas não rodava e a minificação do CSS falhava.

## Alternativas descartadas

- **Só marcar o motor com `sideEffects: false`:** resolve o tamanho, mas esconde o import errado.
- **Regra de lint para o import:** não cobre a pasta `tidy/`, fora do lint, nem imports indiretos.
- **Dividir a tela em pacotes sob demanda:** os arquivos são locais, e o ganho não foi medido.

## Consequências

- O arquivo principal caiu de 9,3 MB para 4,3 MB, e o CSS de 711 KB para 541 KB.
- Os erros da tela no app empacotado mostram nomes curtos; para ler um relato, é preciso a versão do app, o sistema e o texto do erro. Em `pnpm dev` nada muda.
- Código da tela não pode depender de `constructor.name` nem de `Function.name`.
