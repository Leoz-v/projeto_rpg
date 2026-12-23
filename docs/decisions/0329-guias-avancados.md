# 0329 — Guias avançados

- **Status:** aceita
- **Data:** 2026-12-23

## Contexto

O tutorial (nota 0312) é um passeio pela tela: diz onde fica cada coisa. O usuário pediu uma parte mais profunda, sobre certas ferramentas. Paredes, névoa, combate e conteúdo próprio têm detalhes que ninguém descobre só olhando.

## Decisão

- **Guias por ferramenta**, em `src/renderer/src/tutorial/guides.ts`, com o mesmo formato e o mesmo destaque do tutorial. Cada um tem de dois a cinco passos e pertence a uma área: mapas, combate, fichas, preparação, conteúdo, campanha ou atalhos.
- **Só pela ajuda.** O botão "?" separa Tutorial básico e Guias avançados. Os guias nunca abrem sozinhos e não entram no tutorial completo; o último passo dele diz que existem.
- **Passos com detalhes:** além do texto, um passo pode ter uma lista (`tips`) ou atalhos (`keys`).
- **O guia abre a seção de que fala** (`needs.section`), mesmo recolhida. Vale só durante o passo: a preferência salva não muda (`store/guide-focus.ts`).
- **Guias lidos** até o fim ganham uma marca, por computador.
- **Cada papel vê os seus**, inclusive a tela inicial, com o guia de rede e conexão.

## Alternativas descartadas

- **Alongar o tutorial básico:** quem chega precisa de uma visão rápida, e pularia tudo.
- **Um manual em texto no app ou na web:** fica longe da ferramenta e envelhece sem que um teste perceba.
- **Exercícios que pedem para clicar:** mexeriam na mesa real, às vezes para todos (nota 0312).

## Consequências

`e2e/tutorial.spec.ts` percorre todos os guias dos três lugares e falha se um alvo sumir. O texto não é conferido por teste: quem muda uma ferramenta revisa o guia dela. Os guias não abrem as janelas das ferramentas do mapa nem as fichas; destacam o botão e explicam em palavras.
