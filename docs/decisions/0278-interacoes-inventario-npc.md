# 0278 – Organização do inventário de NPC

## Contexto

A aba Equipamento do NPC reutiliza as tabelas Quadrone, mas faltavam filtros, fixados e organização de itens da ficha React de personagem.

## Decisão

Filtros de equipamentos e sintonia, favoritos, fixados com contadores, ordenação e seções personalizadas atuam apenas na apresentação dos itens existentes da instância. Preferências são locais por campanha, jogador e token. As referências Gear do bloco permanecem separadas e não viram itens de inventário.

Arrastar uma pilha ou recipiente na edição do inventário despacha apenas as operações de transferência e movimentação já existentes, com revisão, origem, quantidade e destino validados novamente no Host. Não se permite arrastar itens equipados/sintonizados nem criar ciclos de recipientes. O formulário de transferência continua disponível.

## Consequências

A apresentação usa os componentes React compartilhados; regras e persistência não mudam. Sem novo protocolo ou migração.
