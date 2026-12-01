# 0105 — O que muda um ataque

## Contexto

O 12b2 é a segunda parte do grupo "ataques no turno" (nota 0104). Ele cobre o que muda um ataque: Vantagem contra certos alvos, a troca da maestria, o tipo de dano, os efeitos do Brutal Strike e o acerto do Peerless Aim. Antes, tudo isso era texto ou a Vantagem declarada à mão.

Escolhas do usuário, em 01/12/2026:
- **Vantagem automática no combate:** Studied Attacks, Steady Aim, Precise Hunter, Grappler e Reckless Attack. Fora do combate, vira lembrete.
- **Brutal Strike:**
  - os efeitos são escolhidos no ataque, como as opções do Cunning Strike;
  - Hamstring, Staggering e Sundering viram efeitos temporários do combate;
  - o empurrão do Forceful Blow fica como nota.
- **Tactical Master e Empowered Strikes:** escolhidos na barra de rolagem, como o tipo de dano da arma do pacto.

## Decisão

- **Efeitos novos** (docs/effects-spec.md 3.52 a 3.54):
  - `attack_advantage`, contra o alvo:
    - marcado pela magia do personagem (`markedBy`);
    - Agarrado por ele (`grappledByYou`);
    - que ele errou antes (`missed`).
  - `mastery_swap`;
  - `unarmed_damage_type`.
- **Mudanças em efeitos que já existiam:**
  - predicado `attackAbility` (o Reckless Attack ganha a Vantagem nos ataques com Força, sozinho);
  - `attack_rider` ganha:
    - `forgoAdvantage`: tira toda Vantagem e é recusado com Desvantagem;
    - `requiresUse`: só com o estado do Reckless Attack ativo;
  - `rider_option` aceita 0 dados;
  - parte `combat_effect` (`steady`, `hamstring`, `staggering`, `sundering`);
  - uso próprio `hit` (só em ataques);
  - recarga `turn_start`;
  - reforço de magia `die` (Foe Slayer: o d6 do Hunter's Mark vira d10).
- **Hill's Tumble e Punch and Grab** usam o que já existia: a característica usada a partir de um ataque que acertou (`onHit`, nota 0083). Cloud's Jaunt é uma característica que gasta um uso do Giant Ancestry.
- **Na ficha:**
  - `attackAdvantages` e `masterySwap`;
  - nos ataques, `damageTypes`: os outros tipos à escolha. Vale para a arma do pacto e para o Ataque Desarmado com Empowered Strikes;
  - `pact` passa a ser só a marca.
- **Efeitos temporários do combate novos:**
  - `studied`, `steady` e `sundering` se gastam no próximo ataque que valem;
  - `staggering` se gasta na próxima salvaguarda forçada do alvo. As ações que regravam o combate na mesma mudança (uma característica com salvaguarda) não o devolvem;
  - `hamstring` é um rótulo no token, como o Slow: o app não conta o deslocamento.
- **Peerless Aim:**
  - o recurso volta no início do turno do personagem no combate (`turn_start`) e em qualquer descanso;
  - no ataque que espera a decisão (nota 0079), o uso faz o erro acertar, sem crítico e sem mudar o d20.
- **Protocolo** (`PROTOCOL_VERSION = 66`):
  - `mastery` no `attack.make` e no ataque que espera;
  - os efeitos temporários novos.

## Alternativas descartadas

- **Só lembretes para a Vantagem:** o usuário escolheu automática no combate. O Host já fazia isso com o Vex e o Stunning Strike.
- **Hill's Tumble como dano extra sem dados:** o `attack_rider` não pode ter partes (o schema dos efeitos ficaria circular). O uso no acerto (`onHit`) já faz o mesmo e mostra o botão no ataque.
- **Tactical Master como preferência na ficha:** a troca vale para um ataque; a barra de rolagem já tem o "Próximo ataque".

## Limites conhecidos

- **Steady Aim:** o "não se moveu neste turno" fica como lembrete, e o deslocamento 0 como nota.
- **Staggering Blow:**
  - o "sem Ataques de Oportunidade" é nota;
  - a Desvantagem acaba no início do próximo turno do bárbaro, mesmo se o alvo não fizer salvaguarda até lá;
  - numa salvaguarda de aura no início do turno do alvo, o efeito pode durar até o fim, por causa da gravação do combate no fim do turno.
- **Grappler:** só sabe quem agarrou quando a condição veio de uma ação com quem impõe. A posta à mão vira lembrete.
- **Peerless Aim:** fora do combate, o uso volta só com o descanso ou com o mestre.
- **Para o 12b3:** Overcome Defenses, Overwhelming Strike, Horde Breaker, o Monk's Focus e as reações.
