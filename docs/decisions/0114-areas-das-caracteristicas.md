# 0114 — Áreas das características

## Contexto

O 12d3 é o último PR do 12d (nota 0111) e fecha a frente de características. Restavam as características com área:
- **Aura Expansion:** a Aura of Protection passa a 30 ft. Hoje as auras do paladino (Protection, Courage, Devotion) só valiam no próprio paladino, então a expansão não mudaria nada;
- **Holy Nimbus:** dano Radiante em quem começa o turno na aura, Vantagem contra Corruptores e Mortos-vivos, luz do sol. Uma vez por descanso longo, ou de volta com um espaço de 5º círculo;
- **Sculpt Spells:** como o Careful Spell, nas magias de Evocação, até 1 + o círculo;
- **Land's Aid:** salvaguarda de CON numa Esfera e cura numa criatura;
- **Nature's Sanctuary:** um Cubo de 15 ft em que os aliados têm meia cobertura e a Resistência do Nature's Ward.

Escolhas do usuário (02/12/2026), todas as recomendadas:
- **As auras do paladino** valem nos aliados pela distância no mapa, como as auras passivas dos monstros (nota 0101);
- **Nature's Sanctuary:** o gabarito no mapa e a Resistência aplicada pelo Host; a meia cobertura vira lembrete;
- **Holy Nimbus:** o dano automático; a Vantagem e a luz do sol como nota.

## Decisão

- **Efeito `ally_aura`** (3.67):
  - as de mesmo id se juntam: o maior raio, os efeitos somados (`flat_bonus`, `resistance`, `immunity`) com os números do dono, e o dano em inimigos (`enemyTurnStart`);
  - entra na união base, para estar também no estado do Holy Nimbus.
- **No contexto da sessão,** a ficha que o Host calcula para um personagem ganha, como ajustes a mais, os efeitos das auras dos aliados que o alcançam no mapa (o dono vivo e sem estar Incapacitado). Assim valem as salvaguardas forçadas, as rolagens da ficha e as imunidades, sem mexer em cada caminho. O cálculo sem as auras fica guardado por objeto do personagem.
- **Monstro do lado dos jogadores:** recebe o bônus nas salvaguardas que o Host rola, pelos efeitos de magia do token.
- **Holy Nimbus:**
  - um `buff` com a aura que causa dano no início do turno de um inimigo dentro, como proposta (`trait_damage`);
  - um segundo uso recupera com um espaço de 5º círculo (o `slotCost` da nota 0111).
- **Sculpt Spells:**
  - efeito `sculpt_spells` (3.68) e `sculpt` no `spell.effect`;
  - usa o mesmo caminho do Careful (passa sozinho e sem dano), agora com o nome de quem protege na nota.
- **Land's Aid:** a cura com `chosen` vai na criatura de `targetTokenId`, ao lado dos alvos da salvaguarda.
- **Nature's Sanctuary:**
  - `area` e `areaAllies` no uso, e a origem `{ characterId, featureId }` no gabarito, que dura até alguém tirar;
  - quem está dentro, pela posição atual, ganha as Resistências de quem usou que vêm da fonte (o terreno do Círculo da Terra) e o lembrete nos ataques.
- **Protocolo:** `PROTOCOL_VERSION = 73` (a 72 e a nota 0113 ficaram com as paredes 3D, do #154).

## Alternativas descartadas

- **As auras como nota:** o Aura Expansion não teria efeito, e as auras ficariam com a mesa.
- **Mudar a ficha guardada dos aliados:** a aura depende da posição. A ficha da tela mostra a do personagem, e o Host aplica a aura na hora.
- **Nature's Sanctuary só com o gabarito:** a Resistência ficaria com a mesa, e o Host já sabe quem está dentro.
- **Holy Nimbus só como estado:** o dano é automático pelo texto, e o Host conhece as posições.

## Limites conhecidos

- **A ficha da tela não mostra o bônus da aura;** ele vale nas rolagens e nas imunidades que o Host aplica.
- **Monstro aliado:** recebe só o bônus nas salvaguardas, não as imunidades da aura.
- **Holy Nimbus:** a Vantagem contra Corruptores e Mortos-vivos e a luz do sol são notas.
- **Nature's Sanctuary:** o gabarito pode ser posto sem usar a característica (mover é de graça); a duração de 1 minuto e a meia cobertura ficam com a mesa.
- **Land's Aid:** a Esfera não vira gabarito; as criaturas são escolhidas na lista.
- **Sculpt Spells:** "que você vê" fica com a mesa.
