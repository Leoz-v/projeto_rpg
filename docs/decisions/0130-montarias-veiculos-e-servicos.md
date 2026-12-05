# 0130 — Montarias, veículos e serviços

## Contexto

O 22d é a última parte do conteúdo fora da importação (nota 0127). As pp. 100–102 do SRD trazem:
- as montarias, com a capacidade de carga e o bloco na seção de monstros;
- os arreios e os veículos puxados por animais, a barda e as selas;
- os navios, com velocidade, tripulação, passageiros, carga, CA, PV e limiar de dano;
- os estilos de vida, a comida, a bebida e a hospedagem;
- os contratados e a conjuração paga.

Em 04/12/2026, o usuário escolheu os serviços como itens de catálogo. Para este PR, escolheu também:
- a montaria como item ligado ao bloco do monstro;
- um item de barda por armadura;
- um botão "Pagar" para os serviços.

## Decisão

- **Dados:** o `import_gear.py` passa a ler as pp. 100–102, com as tabelas do texto `-raw` e as descrições dos parágrafos em volta. São 73 itens novos:
  - 8 montarias;
  - 10 arreios, veículos puxados, ração e estábulo;
  - 12 bardas, uma por armadura sem o escudo, com 4× o preço e 2× o peso;
  - 7 navios;
  - 2 passagens de navio (rede e cabine);
  - 7 estilos de vida;
  - 17 linhas de comida, bebida e hospedagem;
  - 3 contratados;
  - 7 faixas de conjuração paga.

  O importador confere a quantidade de navios e de linhas de comida, que cada montaria tem bloco no compêndio e que os preços das passagens aparecem no texto.
- **Schema:** três campos opcionais no `GearSchema`:
  - `mount`: `{ monsterId, carryingCapacity }`;
  - `vehicle`: `{ speedMph, crew, passengers, cargoTons, ac, hp, damageThreshold? }`;
  - `service`: `{ per?: 'day' | 'mile' }`; sem `per`, o preço vale por vez.
- **Motor:** em `engine/coins.ts`:
  - `COIN_VALUE_CP`, `costInCp` e `purseInCp`;
  - `payCoins` paga com as moedas da bolsa. Gasta primeiro as menores, guarda as maiores que cabem no que sobra e devolve o troco em ouro, prata e cobre;
  - `serviceOf` e `servicePrice`.

  O `inventoryEntryProblems` recusa um serviço: ele se paga, não se guarda.
- **Protocolo (versão 87):**
  - a intenção `inventory.pay` (`{ characterId, itemId, quantity }`), do dono ou do mestre;
  - a entrada `service_paid` no chat.

  O Host confere o item e as moedas, desconta e registra.
- **Tela:**
  - na busca do inventário, o tipo e o preço de cada item; para um serviço, o preço por dia ou milha; para uma montaria, a carga;
  - ao escolher um serviço, a quantidade vira "Dias", "Milhas" ou "Vezes", aparece o total e o botão vira "Pagar";
  - ao escolher uma montaria, a tela aponta o bloco no compêndio de monstros, e o mestre cria o token pelo painel.
- **Sem migração de banco:** o estado não muda de forma. As moedas e o chat já existiam.

## Alternativas descartadas

- **A barda como regra só no texto:** o usuário preferiu os itens prontos.
- **A barda como armadura (`kind: 'armor'`):** vestida pelo personagem, ela mudaria a CA dele. Como equipamento, a barda não tem efeito na ficha. A CA da montaria vem do bloco do token.
- **O serviço no inventário:** não faz sentido guardar uma noite na estalagem, e o jogador teria de ajustar as moedas à mão.
- **Troco em platina ou electro:** o comerciante devolve as moedas comuns. As maiores que o personagem já tinha ficam com ele quando cabem.

## Consequências

- O `import_gear.py` passa a ler o `monsters.json`, para conferir as montarias. O `import_monsters.py` já lia o `gear.json`: cada um usa o que o outro gerou antes.
- O texto de Feed e Stabling é nosso. O SRD só traz a linha da tabela.
- A Military Saddle (Vantagem para continuar montado) e o empuxo de cinco vezes a carga ficam no texto: não há teste de montaria nem carga de veículo na mesa.
- Com isso, o item 6 da Fase 10 (o conteúdo fora da importação) está fechado. Antes dos conversores em TypeScript, entra o resto do SRD que nunca foi importado: Trinkets, o Gameplay Toolbox, a fabricação e os restos do backlog (escolha do usuário, 04/12/2026; roadmap, item 7).
