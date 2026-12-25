# 0363 — Contrato Studio para as extensões das fichas de item

## Contexto
As extensões do motor (0341–0361) alteraram a árvore de schemas. Compendium Studio verifica o identificador da árvore antes de reconstruir seu conversor; o contrato ainda apontava para a revisão anterior.

## Decisão
Atualizar o alvo de `src/shared/studio-contract.ts` à árvore `510d33377f0ad05dfe867b789141c4a6d64f7a77`, mantendo expressamente todos os alvos anteriormente reconhecidos. O número deve ser recalculado se a integração da branch mudar a árvore de schemas. O leitor aceita a extensão v1 e os pacotes v2 anteriores; a validação das próprias definições continua obrigatória.

Componentes materiais de magias exportadas apenas como texto não recebem requisitos de estoque automaticamente. Isso exigiria declarações de suprimentos e vínculos revisados com itens reais, e não inferência do texto fonte.

## Alternativas descartadas
Invalidar pacotes anteriores, alterar marcadores de versão sem verificar a árvore real ou inventar materiais consumíveis no importador.

## Consequências
O conversor pode ser reconstruído a partir do alvo atualizado; não é necessário reexportar pacotes existentes apenas por causa desta mudança. Não foi alterado o conversor do Compendium Studio ou uma campanha existente.
