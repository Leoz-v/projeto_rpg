# 0110 — Metamagic depois da rolagem e o Overchannel

## Contexto

O 12c2 fecha o 12c da frente de características (nota 0109). Faltavam três coisas que mexem em dados já rolados ou no dano da magia:
- **Empowered Spell:** rola de novo dados do dano;
- **Seeking Spell:** rola de novo o d20 de um ataque que errou;
- **Overchannel**, do Evocador: dano máximo, com dano Necrótico em quem conjura a partir do segundo uso.

Escolhas do usuário:
- **Antes (nota 0109):**
  - Empowered e Seeking são um botão depois da rolagem;
  - o dano Necrótico do Overchannel é uma proposta para o mestre.
- **Em 02/12/2026:**
  - **Empowered:** o jogador escolhe os dados na entrada do chat (a janela já vem com os mais baixos abaixo da média marcados);
  - **Seeking:** quando o novo d20 acerta, o Host completa o acerto (dano, proposta e condições);
  - **Overchannel:** dano máximo só no turno em que a magia foi conjurada, no combate; fora dele, sempre, com nota;
  - **Um PR só** para as três.

## Decisão

- **Efeitos** (docs/effects-spec.md):
  - `empowered` e `seeking` (3.57) entram nos dados das opções, com custo 1;
  - **novo `overchannel`** (3.61): o filtro de magias do `spell_boost`, o maior círculo do espaço e o `backlash` (o dado e o tipo). O motor ganha `spellMatches`, o filtro do `spell_boost` agora compartilhado.
- **No motor** (`rules-engine/metamagic`):
  - `checkAfterRoll`: a opção conhecida e os pontos; vale mesmo com outra opção já usada na conjuração, e a opção sem custo do turno (Arcane Apotheosis) também vale aqui;
  - `rerollDamageDice`: rola de novo os dados escolhidos, e o total do grupo muda pela diferença;
  - `checkOverchannel` e `overchannelBacklash` (o uso N rola N dados por círculo; o primeiro não tem custo);
  - `MAX_RNG`, um RNG que tira o máximo, para o dano do Overchannel ficar registrado como qualquer rolagem.
- **Intenção nova `spell.metamagic`:** `entryId`, `option`, `dice` (no Empowered) e `damageType` (no Seeking, quando a parte deixa a escolha e o erro não a registrou). Só o dono do personagem que conjurou ou o mestre; uma vez por entrada.
  - **Empowered:**
    - vale num `attack_roll`, `save_roll` ou `spell_damage` com proposta pendente;
    - os dados vão até o modificador de CAR, mínimo 1;
    - troca cada proposta pelo dano novo, pelas defesas do alvo (na salvaguarda, pelo resultado atual dela);
    - publica `metamagic_roll`.
  - **Seeking:**
    - rola o d20 de novo no mesmo modo, com o resto do total igual;
    - publica um `attack_roll` novo com `rerollOf`;
    - no acerto vêm o dano, as condições e a proposta, pela mesma função dos ataques de magia (agora uma por alvo);
    - a metade do dano proposta no erro (Acid Arrow) sai.
- **Overchannel em `spell.cast`** (`overchannel: true`):
  - o Host conta o uso em `resourcesSpent.overchannel`: o descanso curto guarda a contagem, e o longo zera, como os outros gastos;
  - grava em `spell_cast.overchannel` o uso e o turno do combate;
  - do segundo uso em diante, rola o dano em quem conjura e cria a proposta no token dele, sem Resistência nem Imunidade;
  - no `spell.effect` e no Seeking, o dano da magia sai no máximo enquanto o turno for o gravado; depois, normal, com nota no ataque.
- **Protocolo:** `PROTOCOL_VERSION = 69`.

## Alternativas descartadas

- **Empowered com o Host escolhendo os dados sozinho:** mais simples, mas tira a escolha do jogador. A janela marca os mais baixos e o jogador muda.
- **Seeking só avisando o acerto** (como o Improve Fate num ataque): deixaria o dano e as condições do acerto para o mestre, que é justamente o que o Seeking muda.
- **Overchannel em toda a conjuração, sem conferir o turno:** errado nas magias que duram e voltam a causar dano depois.
- **Contar o Overchannel pelo chat:** o chat do estado é uma janela e não guarda tudo desde o descanso. A contagem nos usos gastos é a fonte da verdade e volta sozinha no descanso longo.
- **Overchannel como recurso na ficha:** apareceria no painel como "usos", sem máximo de verdade.

## Limites conhecidos

- **Empowered:**
  - não vale depois de um Cutting Words no mesmo dano, nem numa proposta com reação ao dano (o mestre acerta);
  - na salvaguarda, os alvos cujo dano já foi aplicado ficam com o mestre, com nota.
- **Seeking:**
  - não vale num d20 já mudado (Improve Fate, reação de monstro);
  - o bônus de uma rolagem só (Empowered Evocation) vai no ataque rolado de novo só se ele era o primeiro da parte.
- **Overchannel:**
  - só para os personagens;
  - fora do combate, a mesa confere se é o turno em que conjurou;
  - nas salvaguardas e no dano direto, a nota de "fora do turno" não aparece na entrada (o dado mostra o dano normal).
- **Arcane Apotheosis:** a opção sem custo do turno vale para Empowered e Seeking, uma vez por turno contando com a da conjuração.
