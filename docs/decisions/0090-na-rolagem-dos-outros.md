# 0090 — Usos na rolagem dos outros

## Contexto

Parte 6d da Fase 9 (nota 0086), dividida em duas: 6d1, Cutting Words (College of Lore) e Improve Fate (Boon of Fate) em ataques, dano e rolagens da ficha; 6d2, as salvaguardas (Countercharm, e o Improve Fate nelas). Esta nota é da 6d1.

Essas características agem na rolagem de outra criatura, quase sempre um monstro, que o Host rola e resolve na hora.

## Decisão

Escolhas do usuário:

- **Depois, no chat:** o botão fica na entrada já resolvida, enquanto a consequência ainda está pendente (a proposta de dano não foi aplicada). O Host refaz a conta. A mesa não para esperando o Bardo em todo ataque de monstro.
- **Duas partes:** a 6d2 mexe em condições já aplicadas (o Countercharm desfaz a condição imposta, decisão já tomada) e fica separada.

No modelo:

- Efeito `roll_reaction` (`docs/effects-spec.md` 3.40): `resource`, `dice` (com `byLevel`), `apply` (`subtract` ou `choose`), `rolls` e `reaction`. A ficha lista em `rollReactions`; o motor também tem `reduceDamage`, que tira o valor do dano já passado pelas defesas (pela metade com Resistência, em dobro com Vulnerabilidade).
- `roll.react` (versão 54) e a entrada `roll_reaction`. Uma vez por entrada e parte (o d20 ou o dano), conferido pelo chat. No ataque, o total novo é comparado com a CA atual do alvo; o acerto que vira erro tira a proposta. A Reação usada é a mesma de `combat.usedReactions` (nota 0088).
- **Propostas para quem vê a rolagem:** para o jogador saber se o dano ainda está pendente, as propostas passam a ir para todos os jogadores que veem a rolagem de origem (antes, só o dono do alvo), menos as contra tokens ocultos. O valor já estava na entrada do chat; aplicar continua só com o mestre.
- Na tela, os personagens de quem olha com esses usos são calculados uma vez no chat (`useRollReactors`). O botão aparece nas entradas com dano pendente e, nas rolagens sem proposta (d20 da ficha, erro, dano solto), nas 10 últimas do chat.
- Curadoria: Cutting Words (o dado da Bardic Inspiration) e Improve Fate (2d4, um uso por descanso, lembrete na iniciativa). Backlog: 695.

## Alternativas descartadas

- **O Host espera antes de cada rolagem:** mais fiel ao momento da regra, mas pararia quase todo ataque de monstro com um Bardo de Lore na mesa.
- **Mostrar o botão em qualquer entrada antiga:** a recusa do Host viria tarde; a janela das 10 últimas é previsível.

## Limites conhecidos

- O erro que passa a acertar (Improve Fate a favor) não rola o dano: o chat avisa o mestre.
- O que o acerto já fez além do dano (maestria, efeitos de magia) fica com o mestre, com nota.
- O Improve Fate não volta sozinho ao rolar a Iniciativa (só o lembrete); volta nos descansos.
- O alcance de 60 ft e "que você vê" ficam com a mesa.
- O corte no dano vai na maior parte do dano; em danos de vários tipos com defesas diferentes, a conta é aproximada.
