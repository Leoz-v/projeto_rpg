# 0187 — Rascunhos de definições de itens homebrew

## Contexto
O Tidy passou a oferecer salvamento explícito com revisão esperada. O compêndio SRD é imutável e a inspeção do inventário não edita definições (nota 0155). O editor de conteúdo está previsto na nota 0084.

## Decisão
Persistir um catálogo separado de rascunhos de itens homebrew na campanha, com CRUD exclusivo do mestre, validação pelo ItemSchema, limites de tamanho e revisão otimista. A primeira tradução do patch Tidy cobre nome, descrição e campos de armas que correspondem diretamente ao schema. A substituição nativa valida a definição inteira, inclusive efeitos; não interpreta texto, scripts ou configurações sem correspondência. IDs de conteúdo e tipo são imutáveis.

## Alternativas descartadas
Editar o SRD ou uma cópia no inventário; aceitar campos desconhecidos; publicar automaticamente antes de implementar consulta, invalidação de caches e sincronização do compêndio.

## Consequências
Protocolo 134 e nova migração da campanha. Rascunhos não aparecem aos jogadores, não entram no motor em jogo e não alteram itens existentes. A próxima etapa deve integrar publicação ao compêndio e conectar a interface Tidy ao contrato. Não há alteração de regras.
