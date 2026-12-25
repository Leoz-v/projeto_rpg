# 0350 — Consumo de materiais e reservas do personagem

## Contexto

As tabelas de atividades de Tidy Quadrone exibem consumo de recursos; a nota 0349 introduziu custo de unidades/cargas da própria instância. Atividades de itens também podem exigir materiais, espaços de magia e recursos de uma ficha.

## Decisão

Atividade nomeada declara até oito custos extras: material (identificador do compêndio e quantidade), espaço de magia (círculo e quantidade), espaço de Pacto separado, recurso de personagem (ID nativo e quantidade). Custos não aceitam reservas repetidas. Referências materiais são validadas na publicação. O motor puro calcula os saldos e o plano inteiro com as regras nativas, sem dados fornecidos pelo cliente. Materiais saem do inventário principal em ordem estável, sem tocar a instância que executa, itens equipados/sintonizados, pactos, variantes, pergaminhos ou itens com cargas. Itens não identificados não são gastos automaticamente. O Host aplica o consumo e as partes na mesma sequência transacional, preservando IDs dos itens restantes, espaços criados e recursos não afetados. A ficha mostra saldos reais e bloqueios, e o chat registra os custos efetivamente pagos.

## Limites

O recurso usa um ID nativo de característica, que pode não existir na ficha atual; nesse caso a ação é indisponível. Custos de atributos arbitrários, dados de vida, fórmulas de escala e contadores independentes continuam sem implementação. Não há consumo de estoques de grupo/veículo ou dentro de recipiente automático: transfira ao inventário principal. Não se introduzem novas regras de ativação, conjuração ou descanso.

## Consequências

Protocolo 291. Campo opcional em atividades e chat; definições e campanhas antigas mantêm o comportamento.
