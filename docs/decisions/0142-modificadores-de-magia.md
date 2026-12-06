# 0142 — Modificadores de magia

## Contexto

O segundo PR do grupo "ataque e defesa" do 23g (o 23g2b; o 23g2a é a nota 0141). Seis magias que já tinham parte estruturada deixavam um pedaço com o mestre.

O que o SRD 5.2.1 diz:
- **Ray of Enfeeblement:** na falha, Desvantagem nos Testes d20 com Força, e o alvo tira 1d8 de todo o dano que rola. No sucesso, Desvantagem na próxima jogada de ataque até o início do próximo turno de quem conjurou. Antes, só a Desvantagem nas salvaguardas e nos testes de Força entrava.
- **Faerie Fire:** quem falhou não se beneficia de Invisível. Antes, só a Vantagem contra o alvo.
- **Protection from Evil and Good:** os seis tipos de criatura não possuem o alvo nem o deixam Enfeitiçado ou Amedrontado. Antes, só a Desvantagem nos ataques deles.
- **Freedom of Movement:**
  - magias e efeitos mágicos não reduzem o Deslocamento nem impõem Paralisado ou Impedido;
  - o Terreno Difícil não afeta o alvo;
  - o alvo escapa de amarras não mágicas com 5 ft de movimento.

  Antes, só o Deslocamento de natação.
- **Holy Aura:** o Corruptor ou Morto-vivo que acerta um alvo com um ataque corpo a corpo faz uma salvaguarda de CON ou fica Cego até o fim do próximo turno dele.
- **Hunter's Mark:** quem conjura tem Vantagem nos testes de Percepção e Sobrevivência para achar o alvo.

## Decisão

- **Motor:**
  - quatro efeitos novos no catálogo:
    - `revealed` (3.80);
    - `condition_ward` (3.81), com `from` ou `magical`;
    - `hit_retaliation` (3.82), com a CD posta pelo Host como a do Sanctuary;
    - `damage_penalty` (3.83);
  - `casterEffects` no bônus de magia e `onSuccessNextAttack` na salvaguarda;
  - em `spell-modifiers.ts`: `conditionWard`, `withoutRevealed` e `retaliationApplies`;
  - a ficha tira Invisível das rolagens com `revealed`;
  - num monstro, a Vantagem ou Desvantagem nos ataques com um atributo (`when: { attackAbility }`) vira lembrete, porque o bloco não diz o atributo do ataque.
- **Dados:** as seis magias ganham os efeitos, e as entradas saem do backlog. Ficam com o mestre:
  - o −1d8 fora das jogadas de ataque;
  - a possessão e a nova salvaguarda da Protection from Evil and Good;
  - o movimento da Freedom of Movement.
- **Host (protocolo 99, sem migração):**
  - **A origem das condições:** `imposeConditions` sabe de onde vem a condição:
    - **magia:** o tipo de quem conjurou, mágica;
    - **item:** um Humanoide, mágica;
    - **ação, aura ou engolida de monstro:** o tipo do bloco.

    A condição barrada vira a nota "<efeito>: sem <condição>". Na falha da salvaguarda de magia, a nota fica numa `spell_applied`.
  - **O Faerie Fire** vale no `conditionsOf` (monstros e alvos), na ficha e na visão do mapa.
  - **A Holy Aura** rola a salvaguarda de quem acertou, depois do ataque (arma, monstro ou magia), com a duração no turno dele.
  - **O −1d8** entra no `bonus` do dano dos ataques de arma, monstro, magia e item, com nota.
  - **O sucesso no Ray of Enfeeblement:** o efeito temporário `enfeebled`, gasto como o Sap.
  - **O Hunter's Mark:** os `casterEffects` entram em quem conjurou, ligados à magia; ao trocar a marca de alvo, continuam.
- **Tela:**
  - o rótulo do efeito temporário;
  - a descrição legível dos quatro efeitos novos.

## Alternativas descartadas

- **Adivinhar o atributo do ataque do monstro pelo bônus:** a arma mágica e o bônus fora do padrão quebram a conta. O lembrete é previsível.
- **Barrar o `condition.add` do mestre:** o mestre é o override. Sem origem, a proteção não barra.
- **O −1d8 em toda rolagem de dano:** o dano das salvaguardas é rolado uma vez para todos os alvos, por quem conjura. Ficaria um caso à parte em cada caminho; o ataque é o caso comum.
- **A Vantagem do Hunter's Mark como Vantagem de verdade:** só vale para achar o alvo. Fica como lembrete na perícia, e quem rola declara.

## Limites conhecidos

- **O −1d8 fora das jogadas de ataque** (magias com salvaguarda, dano direto) fica com o mestre (parte no backlog).
- **A Protection from Evil and Good:** a possessão e a Vantagem na nova salvaguarda contra um efeito que já está no alvo ficam com o mestre (parte no backlog).
- **A Freedom of Movement:** o Terreno Difícil, o Deslocamento reduzido por magia e as amarras ficam com o mestre (parte no backlog).
- **Com Resistência Lendária**, a falha de quem acertou o alvo da Holy Aura espera o mestre, sem a cegueira.
- **O sucesso no Ray of Enfeeblement** só entra com combate e com quem conjurou nele. Se o mestre usa a Resistência Lendária na falha, ele aplica a Desvantagem.
- **As condições postas por traços e ações de monstro** não contam como mágicas: a Freedom of Movement não as barra.
