# 0088 — Reações ao sofrer dano

## Contexto

Parte 6c da Fase 9 (nota 0086), dividida em duas: 6c1, as reações que mudam um dano antes de ele entrar (Uncanny Dodge, Deflect Attacks e Deflect Energy, Stone's Endurance, Superior Hunter's Defense), e 6c2, o que vale ao cair a 0 PV (Relentless Endurance, Relentless Rage). Esta nota é da 6c1.

O dano de ataques, salvaguardas, magias, itens e características já vira uma proposta que o mestre aplica (nota 0036). Mas a proposta só tinha o total, e só o mestre a via: a reação ficava de cabeça e na conta do mestre.

## Decisão

Escolhas do usuário:

- **O botão fica na proposta de dano, para o dono do personagem alvo e para o mestre.** O jogador passa a receber as propostas contra o próprio personagem (as de rolagens secretas, não); quem aplica continua sendo só o mestre.
- **Uma Reação por rodada, bloqueada no combate:** quem reagiu fica em `combat.usedReactions` até o início do próximo turno dele; fora do combate não há limite, só uma nota.

No modelo:

- Efeito `damage_reaction` (`docs/effects-spec.md` 3.38): `trigger` (`attack_hit` ou `damage`), `reduce` (`halve`, `roll` com dados e bônus, ou `resistance`), `damageTypes`, `resource` e `note`. A ficha lista em `damageReactions`; um de mesmo id que vem depois substitui (Deflect Energy).
- O motor (`engine/damage-reactions.ts`, também em `rules-engine/damage-reactions` para a tela) diz se a reação vale na proposta e calcula o dano depois dela. A Resistência segue a ordem do SRD: vem antes da Vulnerabilidade e não soma com a que o alvo já tem.
- A proposta guarda o dano por tipo depois das defesas (`parts`) e a reação usada (`reaction`, uma por proposta). As salvaguardas que esperam (Resistência Lendária, inspiração) guardam as partes da falha e do sucesso.
- `damage.react` (versão 52) muda o valor da proposta e publica `damage_reaction`. No combate, a Resistência vira um efeito `resistance` até o fim do turno da vez, que entra nas defesas do alvo nos danos seguintes.
- O redirecionamento do Deflect Attacks é uma característica à parte (`deflect_attacks_redirect`, 1 Foco, salvaguarda de DES contra 2 dados de Martial Arts + DES), com o aviso de que só vale depois de reduzir o dano a 0.
- Curadoria: Uncanny Dodge, Deflect Attacks, Deflect Energy, Stone's Endurance (um uso de Giant Ancestry) e Superior Hunter's Defense. Backlog: 699.

## Alternativas descartadas

- **Só o mestre aperta:** menos mudança na visibilidade, mas o mestre precisa lembrar de esperar o jogador antes de aplicar.
- **Esperar o jogador antes de criar a proposta** (como a inspiração): pararia a mesa em todo dano de quem tem a reação, mesmo quando ele não quer usar.
- **Contar todas as Reações do jogo:** Ataques de Oportunidade, Shield e outras não passam por um fluxo do Host; por enquanto, só as reações ao dano contam.

## Limites conhecidos

- "Um atacante que você vê" (Uncanny Dodge) e o alcance do redirecionamento ficam com a mesa, como nota.
- Fora do combate, a Resistência vale só no dano da reação; os outros do mesmo turno o mestre aplica com outro valor.
- A Reação usada num turno e desfeita com `combat.previous` não volta sozinha.
