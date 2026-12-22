# 0309 — Alvo marcado nos ataques e magias

- **Status:** aceita
- **Data:** 2026-12-22

## Contexto

A mira de tokens (nota 0122) sincroniza os alvos marcados, mas quase nenhum formulário os lia. O ataque da ficha saía sem alvo. No painel do mestre, os ataques de monstro iam no primeiro token da lista, com outro marcado. A magia lia a marcação só ao abrir a janela. A recusa de um ataque feito pelos favoritos não aparecia.

## Decisão

Uma regra única, em `components/marked-targets.ts`, para ataques da ficha, do item, das formas e dos monstros, Multiattack, armas de NPC, Cleave, salvaguardas forçadas e magias:

- O alvo inicial é o marcado no mapa por quem usa o app, se ele puder ser alvo ali. Num alvo só, com vários marcados, vale o primeiro.
- Uma escolha no formulário vale até a próxima marcação, inclusive "sem alvo". Limpar a marcação não apaga a escolha.
- Num gabarito de área, os alvos dentro dele têm prioridade.
- No Multiattack, vários marcados são distribuídos, um por ataque; os que sobram vão no primeiro.
- Itens e características de um alvo só continuam começando em quem usa, exceto as características que forçam salvaguarda e a inspiração: uma poção não vai para o inimigo marcado.

A ficha mostra a recusa da rolagem também fora da aba Ações. O protocolo e o banco não mudam; o Host valida os alvos como antes (nota 0226).

## Alternativas descartadas

- **O Host completar o alvo pela marcação:** quem ataca precisa ver o alvo antes de rolar.
- **Limpar a marcação depois do ataque:** atrapalha quem ataca o mesmo alvo várias vezes.

## Consequências

- Sem marcação, a ficha só rola e o painel do mestre começa no primeiro da lista, como antes.
- Um formulário novo com alvo deve usar `useTargetChoice` ou `useTargetSelection`.
