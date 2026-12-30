# 0387 — Contrato do protocolo dividido por área

## Contexto

O `docs/network-protocol.md` chegou a 287 KB. É leitura obrigatória para mudar qualquer mensagem, então cada tarefa pagava pelo catálogo inteiro. A linha da versão guardava todo o histórico em 14 mil caracteres, e temas sem relação tinham ficado aninhados (viagem e fabricação dentro de invocações). O documento também dizia 306 com o código já na versão 307.

## Decisão

- `docs/network-protocol.md` vira um índice curto: transporte, envelope, regras gerais, sequência típica e a tabela dos arquivos. O caminho e os números das seções continuam valendo para os comentários do código e as notas antigas.
- `docs/protocol/` tem as mensagens, o estado e um arquivo por área de `Intent`.
- `docs/protocol/changelog.md` tem uma linha por versão.
- `scripts/protocol-docs.test.mjs` confere a versão no índice e no histórico, os links do índice e se todo `Intent` do schema é citado na documentação.
- O roadmap e as revisões de 2026, encerrados, vão para `docs/historico/`.

O texto foi movido sem mudar o contrato.

## Alternativas descartadas

- **Gerar a documentação a partir dos schemas:** eles não dizem quem pode, o que o Host confere nem o porquê.
- **Dividir também o `effects-spec.md`:** é um catálogo só, com um terço do tamanho.

## Consequências

- Uma tarefa lê o índice (6 KB) e o arquivo da área (de 7 a 43 KB).
- Um `Intent` novo ou uma versão nova sem documentação reprova na CI. O teste confere só se o nome é citado, não se a descrição está certa.
- Mudanças em áreas diferentes deixam de disputar o mesmo arquivo. A versão e o histórico continuam sendo pontos de conflito entre PRs.
