# 0352 — Atividades nomeadas no inventário de NPC

## Contexto

A mesma definição pode ser utilizada por personagem ou NPC. Tidy exibe as atividades de um item na ficha de cada ator. As notas 0349–0351 preparam as atividades declarativas e seus custos de personagem, mas a ficha de NPC só oferecia operações legadas.

## Decisão

A variante concreta declara as mesmas atividades. O Host valida a revisão, o dono, o estado do NPC, a ativação, os alvos e todos os custos antes de publicar. Cura, restauração, condições, ataques, dano, salvaguardas e tabelas usam as partes nativas do item. Atributos, bônus de proficiência e usos do bloco real resolvem os custos e CDs do NPC. O custo de recurso usa o ID de uma reserva limitada real do bloco (incluindo usos por dia); não fabrica espaços. Consumo de materiais na raiz, quantidade, cargas compartilhadas e usos independentes é atômico com os efeitos. A correção de saldo pelo mestre é revisionada. Descansos explícitos e amanhecer recuperam reservas distintas, inclusive dentro de recipientes; a recuperação ao amanhecer é feita no mesmo patch das cargas. O consumo e sua recuperação ficam no log privado do inventário; efeitos seguem a apresentação nativa de combate. A origem da condição usa o tipo publicado do NPC e o tipo de item. A ficha React exibe a atividade, alvos, saldo, custos e bloqueios.

## Limites

Itens que recuperam espaços, custos de espaços de magia/Pacto, efeitos permanentes e buffs com soluções exclusivas de personagem permanecem indisponíveis para NPC. Área declarada usa seleção explícita de alvos, sem gabarito automático de origem NPC. Não há contagem automática da economia de ações. Nenhuma operação altera o bloco publicado.

## Consequências

Protocolo 293: duas ações revisionadas no inventário NPC e origem opcional na falha pendente. Sem mudança de coluna no banco.

A tela importa os cálculos puros de uso, custos e recursos via subcaminhos `rules-engine/item-use`, `rules-engine/item-activity-costs`, `rules-engine/npc-activity-costs` e `rules-engine/monster-uses`, preservando o isolamento do compêndio SRD (nota 0266).
