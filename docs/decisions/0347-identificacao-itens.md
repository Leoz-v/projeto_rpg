# 0347 — Identificação narrativa de instâncias

## Contexto

Em Tidy Quadrone (37992034), o nome e a descrição não identificados aparecem para jogadores e o mestre edita os dados completos. A mesma definição pode corresponder a várias cópias.

## Decisão

`InventoryEntry` ganha uma identificação opcional com nome e descrição públicos alternativos e estado identificado. Somente o Host aceita criação ou alteração pelo mestre, com comparação do estado anterior na edição. A ficha e o formulário de adição permitem preparar/revelar a aparência, sem editar a definição. Pilhas configuradas não se misturam automaticamente; transferência e divisão preservam a configuração. A ficha de jogador substitui a apresentação do item e omite seus metadados de consulta. A ausência do campo preserva o comportamento de campanhas anteriores.

## Alternativas e limites

Não são criadas definições falsas nem regras de identificação ou testes automáticos. O cálculo continua usando o item verdadeiro: esta é a ocultação narrativa da interface, como a apresentação Tidy, **não sigilo do estado de rede**. IDs reais e efeitos derivados podem revelar pistas; esconder a identidade de clientes inspecionando o protocolo exigiria reprojetar a sincronização e derivação da ficha. A edição desta etapa é na raiz do inventário de personagem (ampliada na nota 0348); transferir para outros estoques conserva a identificação. A edição de NPC/estoque/recipiente e a revisão de apresentação de rolagens, fontes de efeitos e chat permanecem etapas separadas. Não se altera a economia, o uso, a sintonização ou os bônus.

## Consequências

Protocolo 288 e campo opcional no JSON de inventário já persistido pelo banco. Sem mudança de colunas ou migração de dados antigos.
