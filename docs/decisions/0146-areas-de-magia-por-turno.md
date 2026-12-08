# 0146 — Áreas de magia por turno

## Contexto

Este é o terceiro e último PR do 23g3 (nota 0144): as áreas por turno.

Duas magias do SRD 5.2.1 ficam no mapa e forçam uma salvaguarda de quem começa o turno dentro da área:
- **Stinking Cloud:** quem falha fica Envenenado até o fim daquele turno e não pode usar a ação nem a Ação Bônus.
- **Sleet Storm:** a salvaguarda vale também para quem entra na área pela primeira vez no turno. Quem falha fica Caído e perde a Concentração.

As duas ficavam com o mestre. O gabarito da magia (nota 0099) já fica no mapa enquanto ela dura (`lasting`).

## Decisão

Escolhas do usuário (07/12/2026):
- **Quando o Host rola:** sozinho, no início do turno, como nas auras dos monstros (nota 0100).
- **O escopo:** só essas duas magias. As de dano que ficam no mapa (Cloudkill, Moonbeam, Spirit Guardians, Incendiary Cloud) seguem pelo clique na parte.
- **A entrada na área:** automática, quando o token se move para dentro.

O que mudou:
- **Motor:**
  - **Parte `save`:** ganha dois campos.
    - `zone`, com `enter` opcional: a área que fica no mapa.
    - `breaksConcentration`: a falha quebra a Concentração.
  - **`conditionsEnd`:** ganha `target_turn_end`, até o fim do turno do alvo. Se for a vez dele, o turno atual; senão, o próximo.
- **Dados:**
  - As duas magias ganham a resolução e saem do backlog.
  - O "não pode usar a ação nem a Ação Bônus" da Stinking Cloud fica no texto.
- **Host (protocolo 103, sem migração):**
  - **No início do turno de cada token,** já no turno novo, o Host procura os gabaritos de magia que duram e têm `zone`. Só valem se a magia segue ativa: quem conjurou está no mapa e, se ela pede Concentração, segue concentrado nela. Para cada gabarito com o token dentro, o Host rola a salvaguarda da parte.
  - **No `token.move` durante o combate,** com `enter`, vale o mesmo se o token (ou a montaria junto) passou de fora para dentro. Também conta quando o mestre arrasta.
  - **Uma vez por turno:** o combate anota cada salvaguarda em `zoneSaves` (gabarito, criatura, rodada e de quem é a vez). A criatura não rola de novo no mesmo turno.
  - **A falha** é a mesma do botão da parte (`applySpellFailure`). A Resistência Lendária e a inspiração esperam como sempre. Com `breaksConcentration`, a Concentração de quem falhou acaba (`failed_save`).
- **Tela:** a descrição da parte diz quem salva sozinho e que a falha quebra a Concentração.

## Alternativas descartadas

- **Um botão no gabarito para rolar de quem está dentro:** é mais um clique a cada turno e fácil de esquecer; as auras dos monstros já rolam sozinhas.
- **Incluir agora as magias de dano que ficam no mapa:** cada uma tem uma regra própria (a área que anda, só inimigos, o dano uma vez por turno). Elas podem usar o mesmo `zone` depois.
- **Disparar a entrada só quando o jogador move (como as armadilhas):** no combate, quem move os monstros é o mestre, e a entrada dele precisa contar.

## Limites conhecidos

- **Fora do combate,** nada rola sozinho. A parte segue usável pelo botão.
- **No `combat.start`,** o primeiro turno não rola: a área conta a partir do primeiro `combat.next`.
- **O mestre arrastando para corrigir uma posição** também dispara a entrada.
- **A área que anda** com quem conjurou (gabaritos que partem do token) usa a posição atual dele.
- **Ficam com o mestre:**
  - o Escuridão Densa das duas magias;
  - o Terreno Difícil da Sleet Storm;
  - o vento que dispersa a Stinking Cloud;
  - o Envenenado da Stinking Cloud em quem é imune a veneno sem ser imune à condição.
