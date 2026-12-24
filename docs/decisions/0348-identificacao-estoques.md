# 0348 — Identificação em todos os estoques nativos

## Contexto

A decisão 0347 introduziu a identificação narrativa na instância de inventário de personagem. A mesma instância pode existir em recipientes, NPCs, grupos, veículos e saque de encontro.

## Decisão

O intent `inventory.identification` tem um portador explícito (personagem, NPC, grupo, veículo, encontro) e identifica uma única cópia por ID, inclusive recipiente e conteúdo aninhado. Somente o mestre pode alterar. Confere a identificação anterior e, quando o portador tem revisão, a revisão exata. Preserva a cópia, recursos, aprovações de NPC, capacidade de carga e demais dados. A ficha de item, a ficha do recipiente e os painéis de estoque usam o mesmo editor nativo. As vistas narrativas de NPC ocultam nome real, descrição e controles de uso na consulta do jogador quando não identificado; as regras continuam no Host.

## Limites

Não introduz testes automáticos de identificação, descrição alternativa de chat nem sigilo de protocolo. Proprietários continuam recebendo dados necessários ao motor e efeitos/rolagens podem revelar pistas. O catálogo continua compartilhado. Não há alteração de regras, modelo da definição ou descoberta automática. A edição atua sobre instâncias existentes; os recursos de transferência preservam a configuração.

## Consequências

Protocolo 289. Campos já persistidos no JSON de inventário, sem migração de coluna.
