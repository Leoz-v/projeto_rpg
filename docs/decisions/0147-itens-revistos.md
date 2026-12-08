# 0147 — Itens revistos

## Contexto

Último grupo do 23g (nota 0139): os itens mágicos deixados com o mestre. Das 85 entradas, a maioria é de quatro tipos:
- narrativa;
- armazenamento;
- movimento, que o Host não controla;
- cena (escuridão, luz, terreno).

Seis grupos tinham regra que o Host consegue resolver com o que já existe ou com pouco a mais:
- **Manuals e Tomes:** os seis que aumentam um atributo. Antes, o mestre lançava um ajuste à mão.
- **Ring of Free Action:** a magia não deixa Paralisado nem Impedido.
- **Cloak of Displacement:** Desvantagem nos ataques contra quem o veste. Para ao sofrer dano e com Deslocamento 0.
- **Talisman of Pure Good e Talisman of Ultimate Evil:**
  - +2 nos ataques de magia;
  - a fenda: na falha, destrói o alvo; no sucesso, 4d6 Psíquico.
- **Mace of Disruption:** com 25 PV ou menos depois do dano, o alvo faz a salvaguarda ou é destruído.
- **Wand of Wonder:** a tabela de d100.

## Decisão

Escolha do usuário (07/12/2026): os seis grupos, num PR só.

- **Motor:**
  - **Uso de item, partes novas:**
    - `permanent`: os efeitos entram para sempre na ficha de quem usa.
    - `table`: as linhas com a sub-rolagem.
  - **Parte `save` do uso de item:** ganha `disadvantageTypes`, `onFailDestroyed` e `successDamage`.
  - **Efeitos:**
    - `attacks_against` ganha `suppressible`;
    - `attack_rider` ganha `afterDamage`.
  - **Mecânica do dano do uso de item:** conta também o `successDamage`.
- **Dados:**
  - **Manuals e Tomes:** a parte `permanent` com `ability_increase` +2, até 30.
  - **Ring of Free Action:** `condition_ward` contra Paralisado e Impedido, só de origem mágica, o mesmo bloqueio do Freedom of Movement (nota 0142).
  - **Cloak of Displacement:** `attacks_against` `disadvantage` com `suppressible`.
  - **Os talismãs:**
    - +2 no ataque de magia;
    - a fenda com uma carga: DES CD 20, com Desvantagem para Fiend e Undead no Pure Good e para Celestial no Ultimate Evil.
  - **Mace of Disruption:** `afterDamage` (25 PV, SAB CD 15, Amedrontado no sucesso).
  - **Wand of Wonder:** a tabela com uma carga, com os textos do SRD e as sub-rolagens (a magia, a criatura, a forma).
- **Host (protocolo 104, sem migração):**
  - **`permanent`:** só em quem usa. O efeito entra como ajuste permanente do personagem, com o nome do item, e o item sai do inventário.
  - **`table`:** o Host rola e põe a linha (e a sub-rolagem) no `item_used`.
  - **Destruir:**
    - **Personagem:** 0 PV e morto, com `death_state` de causa `destroyed`.
    - **Monstro:** 0 PV e `dead`, com uma nota no `damage_applied`.
    - **Nos dois:** a Concentração acaba.

    Também na falha que espera a Resistência Lendária ou a inspiração (`destroy` na falha do item).
  - **Depois do dano aplicado:**
    - **Mace of Disruption:** a salvaguarda do `afterDamage` (só nos monstros dos tipos do dano extra).
    - **Cloak of Displacement:** o efeito temporário `suppressed` de quem sofreu o dano, até o início do próximo turno dele no combate.
  - **Ataques contra quem tem `suppressible`:** a Desvantagem não vale se o efeito está parado ou se o alvo está com Deslocamento 0.
  - **Bloqueios de condição:** passam a ler também os itens ativos do personagem (carregados, vestidos ou sintonizados).
- **Tela:**
  - a linha da tabela no chat do item usado;
  - os rótulos de `suppressed` e da causa `destroyed`.

## Alternativas descartadas

- **Os Manuals e Tomes como passo da construção do personagem:** a ficha seria derivada também deles, mas um item não é uma escolha de nível. O ajuste permanente é a camada do mestre que já existe, agora posta pelo uso.
- **A Wand of Wonder resolvendo cada linha:** são 18 efeitos diferentes (magias, criaturas, áreas). O Host rola e mostra; a mesa aplica pelo que já existe (conjurar a magia, invocar).
- **"Destruído" como dano proposto:** o mestre teria de aplicar um dano igual aos PV, e o personagem cairia a 0 PV em vez de morrer.

## Limites conhecidos

- **O "regains its magic in a century"** dos Manuals e Tomes fica no texto.
- **Os talismãs:**
  - o dano de quem toca ou carrega o talismã fica com o mestre;
  - a fenda que espera a Resistência Lendária e vira sucesso não propõe os 4d6.
- **Mace of Disruption:**
  - o sucesso que espera a Resistência Lendária não põe o Amedrontado;
  - a salvaguarda só roda pelo `damage.apply` (como a salvaguarda repetida).
- **Cloak of Displacement:** fora do combate não para depois do dano.
- **Ring of Free Action:** o Terreno Difícil e o Deslocamento que a magia não reduz ficam com o mestre.
- **Ficam com o mestre:**
  - o efeito da linha da Wand of Wonder;
  - as outras 73 entradas de itens (narrativa, armazenamento, movimento e cena).
