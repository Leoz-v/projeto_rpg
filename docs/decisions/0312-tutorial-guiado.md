# 0312 — Tutorial guiado e ajuda

- **Status:** aceita
- **Data:** 2026-12-22

## Contexto

Quem abre o app pela primeira vez não sabe onde fica cada coisa. O pedido: um tutorial com destaque na tela, que apareça na primeira vez, possa ser pulado e revisto por um botão de ajuda, inteiro ou por tópico.

## Decisão

- **Três visitas:** a tela inicial, a mesa do mestre e a mesa do jogador são telas diferentes. Cada uma se apresenta na primeira vez. Pular vale para as três; concluir vale só para aquela.
- **Botão "?"** no canto superior direito das duas telas, com o tutorial completo e a lista de tópicos do papel de quem olha.
- **Conteúdo como dados** em `src/renderer/src/tutorial/topics.ts`: título, texto, seletor do elemento e o painel que o passo precisa aberto. A mecânica não conhece os assuntos.
- **O tutorial abre os painéis** de que fala e, no fim, devolve a mesa a como estava. Só muda a tela de quem o vê; nada vai ao Host.
- **Sem o elemento na tela** (mapa fechado, sem combate), o passo aparece no centro e diz quando ele surge.
- **`<dialog>` modal nativo**, como nas confirmações (nota 0270): fica acima das janelas e prende o foco. Setas navegam, Esc fecha.
- O que já foi visto fica no `localStorage` (`vtt:tutorial-seen`), por computador. Sem armazenamento, o tutorial não abre sozinho.

## Alternativas descartadas

- **Biblioteca de tour:** mais uma dependência para um destaque e um cartão, com visual e foco próprios.
- **Deixar clicar no elemento destacado:** um clique no meio do passo mudaria a mesa real, às vezes para todos.
- **Um percurso único na primeira abertura:** os painéis da mesa ainda não existem na tela inicial.

## Consequências

- Quem já usa o app também vê o tutorial uma vez, ao atualizar.
- Mudou um painel ou o jeito de usar algo, atualize `topics.ts`. `e2e/tutorial.spec.ts` percorre todos os passos e falha se um elemento sumir, mas não confere o texto.
- Os testes de ponta a ponta abrem o app com o tutorial já visto; `open(nome, { tutorial: true })` simula a primeira vez.
