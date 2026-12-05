# 0132 — Perigos, ambiente e medo

## Contexto

O 23b é a segunda parte do resto do SRD (nota 0131). O SRD traz três grupos:
- **os perigos do glossário (pp. 176–191):**
  - queimadura: 1d4 de fogo no início de cada turno;
  - queda: 1d6 a cada 10 ft, até 20d6, e Caído;
  - sufocamento: Exaustão no fim de cada turno, que sai ao voltar a respirar;
  - desidratação e desnutrição: Exaustão que não sai até beber ou comer o bastante;
- **os efeitos do ambiente (p. 195):** água profunda, frio e calor extremos, água gélida, chuva forte, altitude, gelo escorregadio, vento forte e gelo fino;
- **o medo e o estresse mental (p. 196):** CDs de exemplo, Frightened ou dano Psíquico.

As escolhas do usuário (04/12/2026):
- o catálogo com uma seção no painel do mestre;
- em chamas e sufocando como estado no token;
- a origem da Exaustão guardada.

## Decisão

- **Dados:** um importador novo, `import_hazards.py`, gera os 21 perigos de `hazards.json`.
  - O texto vem do PDF, do título ao fim do trecho, com os exemplos das tabelas de medo e de estresse mental.
  - A mecânica é curada no script. Cada perigo tem a sua citação conferida, como nas armadilhas.
- **Motor:**
  - `HazardSchema`, com o efeito em cinco formas: queda, salvaguarda, Exaustão sem salvaguarda, perigo que dura turnos e só o aviso;
  - `fallDice` e `hazardDc`, para a CD que sobe por hora no calor;
  - `lockedExhaustion` e `clampExhaustionCauses`;
  - `exhaustionAfterLongRest`, que agora mantém os níveis presos.
- **Estado (protocolo 89):** as condições de personagens e tokens ganham dois campos opcionais:
  - `ongoing`: `burning` e `suffocating`;
  - `exhaustionFrom`: os níveis presos à desidratação, à desnutrição ou ao sufocamento.

  Sem migração de banco: os campos são opcionais dentro do JSON que já existe.
- **Host:**
  - `hazard.apply` (só o mestre) faz o que cada tipo de efeito pede:
    - a queda é rolada para cada alvo e proposta ao mestre, com Caído para quem sofre dano. Na água, o Host rola o melhor teste entre Atletismo e Acrobacia, e o sucesso corta o dano à metade;
    - a salvaguarda segue a regra comum (`rollSaves`). Na falha, entram as condições e a Exaustão. Se a falha esperar a Resistência Lendária ou a inspiração, a Exaustão vai junto em `failure.exhaustion`;
    - quem resiste ou é imune ao tipo de dano passa sozinho no frio e no calor, e quem nada não faz a salvaguarda da água profunda;
    - a armadura média ou pesada rola à parte, com Desvantagem, no calor.
  - `hazard.end` (o mestre e o dono) acaba o perigo:
    - apaga o fogo; rolar no chão deixa Caído;
    - voltar a respirar tira a Exaustão do sufocamento;
    - beber ou comer solta a Exaustão presa.
  - **No combate,** o fogo é proposto no início do turno e a Exaustão do sufocamento entra no fim.
  - **Exaustão 6** mata, como no `exhaustion.set`. A regra comum foi separada em `conditionAftermath`.
- **Tela:**
  - a seção "Perigos" no painel do mestre: perigos agrupados, altura da queda, "caiu na água", a vez, outra CD e "metade do dano no sucesso" no estresse mental;
  - nas condições, as etiquetas "Em chamas", "Sufocando" e "Exaustão presa", com os botões.

## Alternativas descartadas

- **Só referência, com a salvaguarda forçada:** o mestre teria de copiar CD, dano e Exaustão à mão, e a Exaustão presa ficaria sem controle.
- **Aplicar o fogo e o sufocamento à mão a cada turno:** é a automação assistida que falha por esquecimento.
- **Exaustão sem origem:** o descanso longo tiraria níveis que o SRD manda manter.

## Limites conhecidos

- **O medo** põe Frightened. A nova salvaguarda no fim de cada turno fica com o mestre, como nota.
- **A queimadura e o sufocamento** só correm no combate. Fora dele, o mestre aplica pelo painel.
- **Se o sucesso que vira falha** (Improve Fate) desfaz a salvaguarda, a Exaustão dada fica com o mestre.
- **Os monstros** não têm a armadura média ou pesada conferida no calor: o bloco não diz o que vestem.
- **A desidratação e a desnutrição** não medem água e comida: o mestre aplica quando faltou.
