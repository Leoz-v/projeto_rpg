# 0283 – Máximo de PV temporário do NPC

## Contexto

A Quadrone distingue máximo base, máximo efetivo, PV temporários e o modificador `tempmax`. A ficha React de NPC só tinha o máximo absoluto e PV temporários.

## Decisão

Manter `hp.max` como máximo efetivo em todas as rotas existentes. Guardar `hp.tempMax` opcional como ajuste manual; máximo base = efetivo menos ajuste. O seletor compartilhado de PV recebe edição absoluta assinada por NPC, com zero removendo o ajuste. O Host valida propriedade, limites e valor anterior. Alterar máximo preserva o dano conforme o motor, sem reviver a 0 PV; a edição do máximo base e a média/rolagem preservam o ajuste.

## Consequências

Protocolo 256; o JSON de PV no banco aceita o campo opcional sem migração. Dano, cura, PV temporários, morte e efeitos preservam o ajuste. Não lhe atribuir uma duração ou magia específica: o ajuste manual permanece até ser alterado.
