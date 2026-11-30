# 0095 — Reações dos monstros

## Contexto

Terceiro PR da frente de monstros da Fase 10 (nota 0092): as reações dos blocos do SRD. São Parry (7 blocos), Riposte, Protection, Whirlwind of Sand, Protective Magic (Mage, Archmage, Lich), Reflexive Antennae e Burst of Ingenuity. Antes, eram só texto.

Escolha do usuário: as reações a um ataque funcionam como a Cutting Words (nota 0090). O mestre usa por um botão depois, na entrada do chat, com uma Reação por rodada.

## Decisão

- **A reação fica na ação de texto do bloco** (`reaction`, como o `multiattack`). Os campos:
  - `trigger`: `hit` e `melee_hit` (o próprio monstro atingido), `ally_hit` (outra criatura a até `range` ft) ou `roll` (um teste ou uma salvaguarda a até `range` ft).
  - `acBonus`, com `untilNextTurn` para o Shield e o Protection.
  - `rollBonus`.
  - `then`: a ação seguinte contra quem atacou; `onlyOnMiss` no Riposte.
  - `note`.
  O importador monta a reação pelo texto, com a curadoria de cada uma.
- **Intenção `monster.react`** (mestre ou quem controla o token), que publica a entrada `monster_reaction`. A CA a mais confere o ataque de novo, com o mesmo código da Cutting Words (`recheckAttack`). Se o acerto vira erro, a proposta de dano pendente sai. O 20 natural continua acertando.
- **O `attack_roll` passa a guardar `attackerTokenId` e `range`.** O `range` permite recusar o Parry contra um ataque à distância. O `attackerTokenId` é o alvo do Riposte e da Reflexive Antennae, rolados pelo Host em sequência (`inSequence`).
- **CA até o início do próximo turno do monstro** (Shield, Protection): um efeito `flat_bonus` no alvo (ajuste do personagem ou `spellEffects` do token), que vale também nos ataques seguintes. Precisa do monstro no combate.
- **Burst of Ingenuity:** soma 2 na salvaguarda forçada, pelo mesmo caminho do Improve Fate (`changeSave` com um valor fixo). Se o resultado vira, a falha é desfeita ou aplicada. Na rolagem da ficha (`d20_roll`), só o total, e a mesa julga.
- **Uma Reação por rodada:** `combat.usedReactions` também guarda tokens. O monstro recupera a Reação no início do próprio turno.
- **Uma mudança por rolagem:** uma `roll_reaction` e uma `monster_reaction` na mesma rolagem (e no mesmo alvo) não se somam. A segunda é recusada.
- **Os botões ficam no chat**, para o mestre: os blocos dos monstros da mesa são carregados uma vez pelo IPC `monsterBlock`. O Host confere alcance, usos e a Reação.

## Alternativas descartadas

- **Perguntar ao mestre na hora do ataque:** pararia cada ataque à espera de uma decisão. O botão depois é a escolha do usuário e segue o padrão da Cutting Words.
- **Um tipo de ação novo (`kind: "reaction"`):** mexeria em cada `switch` das ações. A ação de texto com um campo a mais é o mesmo caminho do `multiattack`.
- **Somar a reação do monstro com a do personagem na mesma rolagem:** exigiria refazer a conta com as duas. É raro na mesa, e o mestre ajusta.

## Limites conhecidos

- O Counterspell da Protective Magic fica com o mestre (parcial `#counterspell`): a mesa ainda não tem a conjuração interrompida.
- O teleporte do Whirlwind of Sand e quem fica Cego perto do destino ficam com o mestre (parcial `#teleport`).
- O que "segurando uma arma", o amuleto do Shield Guardian e "se estiver ao alcance" do Riposte exigem fica como nota para a mesa.
- O ataque de monstro "corpo a corpo ou à distância" não tem `range`: o Parry é aceito, com nota.
- O que o acerto já fez (as condições da ação, a maestria) fica com o mestre quando o ataque vira erro, como na Cutting Words.
