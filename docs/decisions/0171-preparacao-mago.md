# 0171 — Preparação do Mago

## Contexto
O grimório continha todas as magias conhecidas, que podiam ser conjuradas com espaços sem distinguir a preparação diária. A ficha Tidy precisa refletir a autoridade do Host.

## Decisão
Protocolo 120 e nova migração: persistir uma lista opcional, com revisão e janela de alteração, por personagem. A primeira seleção é explícita para não alterar silenciosamente campanhas existentes. O motor limita a lista ao grimório e ao limite derivado do Mago, mantém truques e magias concedidas e permite rituais não preparados sem espaços. O Host valida as escolhas e recusa alterações durante o combate. O dono pode preparar inicialmente e uma vez após descanso longo bem-sucedido, antes da próxima conjuração; o mestre pode corrigir fora de combate. O painel fica junto aos espaços de magia da ficha.

## Alternativas
Não usar flags locais nem editar valores derivados. Não bloquear automaticamente magias de personagens legados.

## Consequências
Compatibilidade de rede exige atualização dos clientes. O escopo é Mago; outras classes, alterações específicas de lista por nível/descanso e fontes especiais ainda usam suas escolhas de construção. Se alterações no grimório invalidarem uma seleção, o motor exclui entradas inválidas e limita a lista; o mestre pode corrigir. A janela de preparação não modela passagem de tempo adicional.
