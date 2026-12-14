# 0243 — Modelos reutilizáveis de encontro

## Contexto

Encontros salvos guardavam IDs de tokens existentes no mapa e estoque de saque. Reutilizar uma composição exigia criar monstros novamente à mão.

## Decisão

- Guardar um modelo opcional no encontro salvo, com variantes nomeadas de dificuldade, grupos de criaturas identificados pelo compêndio, posições relativas em unidades do mundo, quantidade mínima e máxima (lista de posições), equipamento e tabela de saque por chance.
- O mestre escolhe variante e origem no mapa de destino. O Host sorteia quantidades e saque, valida referências e posições e cria novas instâncias de tokens, inventários e encontro numa alteração atômica. O modelo permanece intacto. Iniciar combate é uma ação separada.
- Dados do modelo são exclusivos do mestre. O contrato recebe `encounter.blueprint.save` e `encounter.instantiate`; protocolo 168. O JSON existente aceita o campo opcional, sem mudança estrutural SQLite.
- A interface inicial oferece busca de criaturas do compêndio, edição JSON validada e controles de implantação. Variantes são definidas pelo mestre.

## Alternativas descartadas

- Copiar tokens existentes: acopla o modelo a estado mutável e IDs do mapa original.
- Gerar composição no cliente: contraria autoridade do Host e seu RNG.
- Iniciar combate imediatamente: impede ajustes de formação e seleção de personagens.
- Criar tabela SQLite separada: o JSON de encontros já permite persistir o campo opcional.

## Consequências

Encontros anteriores continuam válidos. O mestre pode reutilizar a composição em mapas distintos sem compartilhar PV, condições, usos ou instâncias de itens. Implantação recusa posições ocupadas e fora do mapa. Equipamento inicial não implica sintonização ou aprovação automática de proficiência e armadura. Edição visual completa do modelo não faz parte desta entrega.
