# 0318 — Abertura em etapas, com barra de progresso

- **Status:** aceita
- **Data:** 2026-12-22

## Contexto

A tela mostrava só "Abrindo…", e a espera crescia com o projeto: a tela inicial dependia de um arquivo único de 4,7 MB, com mapas, dados 3D e fichas. Enquanto ele executava, nada era desenhado, então uma barra comum ficaria parada.

## Decisão

- **A mesa carrega à parte.** A abertura traz só a tela inicial (cerca de 0,6 MB). O resto carrega em seguida, em segundo plano, em quatro partes: mapas, dados, fichas e mesa.
- **Barra por etapas reais** (`src/renderer/src/startup/`). Cada etapa ocupa a fração que levou da última vez neste computador (`vtt:opening-times`, no `localStorage`). Dentro dela, a barra anda nesse ritmo até 90% e só completa quando a etapa termina. A primeira abertura usa estimativas.
- **O aviso fica no `index.html`**, fora do React, e a entrada (`main.tsx`) só cuida dele. A barra anima apenas `transform`, que o Chromium desenha fora da thread que executa o código: ela anda mesmo com a tela ocupada.
- **Quem abre uma mesa antes de ela terminar de carregar** vê a mesma barra, com "Abrindo a mesa…". Uma falha aparece no aviso e no registro de erros.
- **Todo o CSS numa ordem fixa**, em `styles/index.ts`. Sem isso, os estilos da mesa chegariam por último e mudariam a cascata. O arquivo final ficou idêntico ao anterior.

## Alternativas descartadas

- **Barra que só vai e volta:** não diz quanto falta.
- **Só a barra, sem dividir o código:** a espera continuaria crescendo.
- **Janela de abertura separada (splash):** mais uma janela para manter, e não encurta nada.

## Consequências

- Neste computador, com o app em cache, a espera na janela caiu de cerca de 1,05 s para 0,55 s.
- Continua sem cobertura o tempo antes de a janela existir (cerca de 0,5 a 0,7 s): o Electron e o motor de regras carregam no processo main.
- A tela inicial não pode importar a mesa por valor, senão tudo volta para a abertura: `src/main/renderer-bundle.test.ts` confere. Um `.css` novo entra em `styles/index.ts`: `src/main/renderer-styles.test.ts` confere.
