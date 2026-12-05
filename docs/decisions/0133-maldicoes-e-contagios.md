# 0133 — Maldições e contágios mágicos

## Contexto

O 23c é a terceira parte do resto do SRD (nota 0131). O Gameplay Toolbox (pp. 193–194) traz:
- **as maldições:** só uma tem mecânica, a **Possessão Demoníaca**:
  - CAR CD 15 para não ser possuído;
  - num 1 natural de teste d20, o demônio assume;
  - CAR CD 15 no fim de cada turno para retomar o controle;
  - CAR CD 15 depois do descanso longo para acabar;
  - Dispel Evil and Good ou a magia que tira maldições acabam.

  O Bestow Curse e os itens amaldiçoados já existem; as maldições dos monstros e as narrativas ficam com o mestre;
- **os contágios de exemplo**, com a recuperação comum (3 dias e CON CD 15: Vantagem para combater por 24 horas):
  - **Cackle Fever:** 1d4 dias de incubação; um nível de Exaustão até acabar; o riso ao sofrer dano não Psíquico; três sucessos no descanso longo acabam e deixam imune por 1 ano; espalha-se a 10 ft no início do turno; os gnomos não pegam;
  - **Sewer Plague:** 1d4 dias de incubação; um nível de Exaustão; com Exaustão, metade da cura dos Dados de Vida e o descanso longo sem PV nem Exaustão; ao amanhecer, a falha dá Exaustão e o sucesso tira, e acaba no 0;
  - **Sight Rot:** Cego até acabar; Heal e Lesser Restoration acabam; a pomada suprime por 24 horas, e três doses acabam; espalha-se pelo contato.

As escolhas do usuário (05/12/2026):
- a incubação contada pelos amanheceres (o botão "Amanhecer" do mestre);
- a Cackle Fever espalha-se sozinha no combate; o resto, pelo painel;
- só personagens: os monstros ficam com o mestre;
- as maldições dos monstros (Aboleth, Lamia, Mummy, Incubus) ficam para o 23f e o 23g.

## Decisão

- **Dados:** um importador novo, `import_afflictions.py`, gera as 4 entradas de `afflictions.json`.
  - O texto vem do PDF, do título ao fim do trecho; nos contágios, com o da recuperação.
  - A mecânica é curada no script, cada uma com a sua citação conferida, como nos perigos.
- **Motor:**
  - `AfflictionSchema`: a salvaguarda de quem é exposto, as espécies imunes, a incubação, os efeitos (condições e Exaustão comum ou presa), o que muda com Exaustão, o riso, a possessão, como combater, a recuperação, as magias que acabam, a pomada e como se espalha;
  - `AfflictionStateSchema`, o estado no personagem;
  - `catchesAffliction`, `fightAffliction`, `afflictionRestRules`, `halvedHitDieHealing` e `laughterOver`;
  - `contagion` entra nas causas da Exaustão presa (nota 0132).
- **Estado (protocolo 90):** as condições ganham dois campos opcionais, só usados nos personagens:
  - `afflictions`: o estado de cada maldição ou contágio (incubando, sucessos, Vantagem, suprimido, doses, rindo, o demônio no controle);
  - `afflictionGuard`: de quem não pega até o amanhecer, e as imunidades de quem venceu.

  Sem migração de banco: os campos são opcionais dentro do JSON que já existe.
- **Host:**
  - `affliction.apply` (só o mestre) rola a salvaguarda de cada personagem marcado, pela regra comum (`rollSaves`, com a espera da inspiração); `noSave` pega direto;
  - `affliction.end`: pela magia da lista (o mestre e o dono) ou pelo mestre. O Heal, que já tira Cego, acaba sozinho com a Sight Rot;
  - `affliction.care`: a pomada (o mestre e o dono) e os dias de recuperação (o mestre);
  - no "Amanhecer": a incubação, a salvaguarda da Sewer Plague, o fim da pomada e da Vantagem, e as proteções;
  - no fim do descanso longo: as salvaguardas da Cackle Fever e da possessão; a Restlessness;
  - no Dado de Vida: a Weakness, com `halved` na entrada;
  - no combate: o contágio que se espalha no início do turno; o riso e o demônio no fim;
  - no dano aplicado: o riso;
  - a possessão: depois de cada mudança, o Host procura um 1 natural nas entradas novas de quem já estava possuído.
- **Tela:**
  - a seção "Maldições e contágios" no painel do mestre: o resumo, o texto do SRD, "pega sem salvaguarda", outra CD e os personagens no mapa;
  - nas condições, a etiqueta de cada uma com o estado e os botões: pomada, dias de repouso, acabar por magia e acabar.

## Alternativas descartadas

- **Só referência, com a salvaguarda forçada:** a incubação, os sucessos, a pomada e a Exaustão presa ficariam de cabeça.
- **Um relógio de dias na sessão:** o "Amanhecer" já marca o dia para os itens; um segundo relógio poderia desencontrar.
- **Um gancho em cada rolagem de d20** para a possessão: são dezenas de caminhos. As entradas do chat já trazem o natural de quem rolou.

## Limites conhecidos

- **"Por 24 horas"** vale até o próximo amanhecer: a proteção de um infectado, a pomada e a Vantagem da recuperação.
- **A Sight Rot pelo contato** não é automática: o mestre aplica pelo painel.
- **O riso** só vem do dano aplicado pela proposta. O dano digitado à mão pelo mestre não tem tipo e não pede a salvaguarda.
- **O riso fora do combate** não acaba sozinho depois de 1 minuto: o mestre tira o Incapacitado.
- **O que o demônio faz** fica com o mestre: o Host só marca quem está no controle.
- **Sem token na mesa,** o personagem só tem a incubação contada; os efeitos começam quando o token voltar.
- **"Por 1 ano"** da Cackle Fever vira uma imunidade sem prazo.
