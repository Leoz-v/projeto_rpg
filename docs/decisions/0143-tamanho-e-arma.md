# 0143 — Tamanho e arma

## Contexto

O terceiro PR do grupo "ataque e defesa" do 23g (o 23g2c; o 23g2a é a nota 0141 e o 23g2b, a 0142). Duas magias deixavam um pedaço com o mestre.

O que o SRD 5.2.1 diz:
- **Enlarge/Reduce:**
  - **Enlarge:** o tamanho sobe uma categoria, Vantagem nos testes e nas salvaguardas de Força, e os ataques com as armas aumentadas ou desarmados causam 1d4 a mais no acerto.
  - **Reduce:** o tamanho desce uma categoria, Desvantagem nos testes e nas salvaguardas de Força, e os ataques com as armas reduzidas ou desarmados causam 1d4 a menos ("this can't reduce the damage below 1").

  Antes, só as Vantagens e Desvantagens, e o +1d4 só na ficha de personagem. A Potion of Growth e a Potion of Diminution dão os mesmos efeitos.
- **True Strike:** um ataque com a arma usada ao conjurar, com o atributo de conjuração no lugar de Força ou Destreza, o dano Radiante ou o da arma (à escolha), e Radiante extra nos níveis 5 (1d6), 11 (2d6) e 17 (3d6). Antes, sem resolução: o jogador atacava com a arma e o mestre ajustava.

## Decisão

Escolhas do usuário (07/12/2026): o token muda de tamanho sozinho; o ±1d4 nos ataques com arma e desarmados e, no monstro, em todas as ações de ataque; o True Strike pela magia no chat.

- **Motor:**
  - o efeito `size_change` (3.84), com `steps` 1 ou −1;
  - `weapon` e `minimum` no `damage_penalty` (3.83);
  - `replaces` no `attack_ability` (3.13): o atributo substitui o normal, mesmo menor;
  - a parte de magia `weapon_attack`, com o tipo à escolha e o dano extra por nível;
  - `shiftSize` e `resizedToken` em `rules-engine/space`, e `damagePenaltyAmount` (o mínimo do dano);
  - no bloco do monstro valem o `size_change` e o `extra_damage` sem `scope`.
- **Dados:** o Enlarge/Reduce e as duas poções ganham o tamanho e o ±1d4; o True Strike ganha a parte `weapon_attack`. As duas entradas saem do backlog.
- **Host (protocolo 100, banco com uma migração):**
  - **O tamanho:** `resized` no token (de antes e o posto). Depois de cada mudança, o Host soma os `size_change` do personagem ou do token, presos em uma categoria, e muda o token ou o devolve. As formas (Wild Shape, Polymorph) e o Shape-Shift põem o tamanho de base, e o efeito entra por cima.
  - **O −1d4 do Reduce:** só nos ataques com arma, desarmados e de monstro, sem deixar o dano abaixo de 1, com nota.
  - **O +1d4 do Enlarge no monstro:** em toda ação de ataque do bloco, no tipo do primeiro dano da ação.
  - **O True Strike:** o `spell.effect` com a arma de quem conjurou e o tipo põe na arma um ajuste de um ataque (`oneAttack`), e o Host faz o ataque, que não conta na ação Attack. O ajuste sai com o ataque, acerte ou erre; o `attack_roll` leva a parte da magia (`spellOf`), e a parte não se usa de novo. O ataque que espera a inspiração guarda o `spellOf` e o ajuste até ser decidido.
- **Tela:**
  - na magia conjurada, o True Strike pede o alvo, a arma de quem conjurou e o tipo (o da arma ou Radiante), com Vantagem ou Desvantagem;
  - a descrição legível do `size_change`, do `damage_penalty` novo e do `attack_ability` que substitui.

## Alternativas descartadas

- **Só lembrete no tamanho:** o espaço do token entra no alcance, na visão e nas auras; com o token certo, o mapa confere sozinho.
- **Calcular o tamanho natural sem guardar:** o token de monstro pode ter outro tamanho que o do bloco (o mestre escolhe ao criar). Guardar o de antes é previsível.
- **O ±1d4 só nos personagens:** o monstro aumentado é comum (o Duergar, os aliados do mago); o bloco não diz se o ataque é com arma, então vale em toda ação de ataque, como já fazia o −1d8 do Ray of Enfeeblement.
- **O True Strike como ajuste na arma, com o ataque pela ficha:** o jogador precisaria saber que o próximo ataque é o da magia e marcá-lo fora da ação Attack. Pela magia, o Host sabe que o ataque é dela.

## Limites conhecidos

- **O tamanho:** a ficha não muda de tamanho (o espaço é do token); a arma arremessada que volta ao tamanho normal depois de acertar fica com o mestre.
- **O monstro:** o bloco não separa arma de ataque natural, então o ±1d4 vale em toda ação de ataque, inclusive mordidas e garras.
- **Os objetos** (o alvo pode ser um objeto) ficam com o mestre.
- **O True Strike** é só de personagem: a arma vem da ficha.
