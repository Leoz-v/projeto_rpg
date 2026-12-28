# 0381 — Distribuição dos testes por duração no Linux

## Contexto

A divisão circular da [nota 0269](0269-divisao-dos-testes-na-ci.md) equilibra o número de testes. No [PR 372](https://github.com/Leoz-v/projeto_rpg/actions/runs/52303913492/attempts/1), com 20 ou 21 testes por máquina, o Playwright levou de 4,6 a 11,7 minutos.

## Decisão

O [planejador](../../scripts/e2e-split.mjs) ordena os casos pela duração decrescente e atribui cada um à máquina de menor carga prevista. Os testes de janela formam um grupo com o custo somado, para instalar o Openbox uma vez. Mantemos até 12 máquinas, um worker por máquina, a suíte completa para mudanças de código e o check agregado `e2e`.

O [repórter](../../e2e/support/timings.ts) registra milissegundos por arquivo e título nos pushes da main. Após o sucesso do check agregado, um job opcional separado reúne os arquivos e salva um cache com prefixo `e2e-linux-v1-`. A próxima execução usa o cache mais recente disponível. A linha do teste serve apenas para a seleção do Playwright. Cada teste novo ou renomeado recebe o peso central das durações conhecidas da suíte atual. Sem histórico, todos recebem peso 1. A lista de casos sempre vem do checkout atual.

## Alternativas

Aumentar a concorrência no mesmo runner amplia a disputa por recursos na renderização por software. Manter uma tabela de tempos no Git exigiria atualizações manuais. Recompilar o app em cada máquina ainda permite executar as máquinas em paralelo sem aguardar um job de build e a transferência do pacote.

## Consequências e verificação

Na simulação com os 245 casos comuns a três execuções, usamos os tempos da rodada anterior para planejar a seguinte. A maior soma de durações caiu de 610 para 502 s entre o [PR 371](https://github.com/Leoz-v/projeto_rpg/actions/runs/52122196125) e o [merge](https://github.com/Leoz-v/projeto_rpg/actions/runs/52127364318), e de 691 para 497 s entre o merge e a primeira tentativa do PR 372. Os tempos do console são arredondados. A simulação exclui filas, dependências, compilação e transferência de artefatos. A duração de cada caso pode variar entre máquinas.

A primeira execução sem cache inicia a coleta. Conferir no log de `Split tests` quantos casos têm duração conhecida e acompanhar a máquina mais lenta nas rodadas seguintes. O histórico é opcional. Falhas no planejamento ou nos testes continuam bloqueando o check. Para invalidar o histórico ao mudar o formato, alterar o prefixo de gravação e restauração na [CI](../../.github/workflows/ci.yml).

## Trabalho por teste

Os testes de localização montam o EditorUI com o ToolController no Vitest (happy-dom). Assim podemos selecionar camadas e verificar os textos dos controles sem iniciar o Electron nem renderizar o mapa. A simulação do DOM não mede visibilidade ou layout. Mantemos no Playwright as interações que dependem da janela, do WebGL e da comunicação entre clientes. O motor confere os limites das rolagens com dados fixos e o Playwright verifica a faixa do total exibido.

As capturas intermediárias para inspeção manual usam `E2E_SCREENSHOTS=1`. A captura automática em caso de falha continua no fixture do Playwright.
