# 0167 — Visibilidade de facções

A configuração opcional mantém facções antigas públicas. O mestre escolhe pública, membros (donos de personagens membros) ou mestre apenas, e se a lista de membros mostra todos ou somente os próprios personagens. Relacionamentos com facções não visíveis são omitidos. A projeção é aplicada a snapshots e patches; alteração de propriedade ou associação recalcula o registro autorizado. Não é possível revogar informações já vistas. Protocolo 116; JSON existente, sem migração SQL.
