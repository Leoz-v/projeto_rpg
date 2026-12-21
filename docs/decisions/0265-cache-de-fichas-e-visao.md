# 0265 — Cache de fichas e do contexto de visão no Host

## Contexto

A cada ação, o Host monta um patch filtrado por jogador, comparando o que cada um percebia antes e depois. A visão recebia a função de ficha sem cache: com 5 jogadores, uma mensagem de chat calculava 35 fichas. A grade de luz e a detecção também eram refeitas a cada estado novo, inclusive nos mapas em que nada mudou.

## Decisão

- **Ficha guardada por registro** (`src/main/character-sheet.ts`): o registro do personagem é imutável, então o resultado fica num `WeakMap` por compêndio e registro. Vale para a sessão, a visão e as consultas da tela. Quem recebe a ficha não pode alterá-la. O teste de ferramenta pedido na hora não é guardado.
- **Contexto de visão reaproveitado entre estados** (`src/main/session/visibility.ts`): o contexto de um mapa (luz, perfis, observadores e detecção por jogador) continua valendo enquanto forem os mesmos objetos o mapa, os tokens dele, os personagens, o conteúdo da campanha e a geometria da cena.
- **Mudanças que não afetam a visão** (chat, combate, filas) não comparam luzes, tokens nem o log já enviado.
- A criatura usada na visão vem do conteúdo **do estado avaliado**, não do estado atual da mesa. Sem isso, editar um monstro homebrew poderia deixar um perfil antigo no contexto reaproveitado.

## Alternativas descartadas

- **Cache com chave por conteúdo (hash ou JSON do personagem):** calcular a chave custa mais que comparar a referência.
- **Listar quais operações do patch afetam a visão:** uma operação nova esquecida deixaria um jogador ver o que não devia. Comparar as referências do estado não depende dessa lista.

## Consequências

- Numa campanha sintética (5 jogadores, 95 tokens, 6 mapas com névoa automática), montar os 5 patches caiu de ~35 ms para ~0,2 ms numa mensagem de chat, e de ~32 ms para ~2,5 ms num movimento.
- O estado da sessão precisa continuar imutável: alterar um personagem, mapa ou token no lugar deixaria o cache velho.
- Um dado novo que a visão passe a ler do estado precisa entrar na comparação de `computeVisionCache`. `visibility-cache.test.ts` compara a visão com cache com a calculada do zero.
- Sem mudança de protocolo, banco ou regras.
