# 0159 — Diário sincronizado do personagem

## Contexto

As anotações Tidy eram locais e não acompanhavam o personagem entre computadores.

## Decisão

Guardar até 20 entradas por personagem em coluna JSON do banco da campanha, com identificador, revisão e data gerados pelo Host. O dono e mestre podem criar, editar e excluir; todos os demais recebem somente entradas explicitamente compartilhadas. Filtrar snapshots e patches, inclusive mudanças de visibilidade. A ficha limitada permite leitura. Comparar revisão antes de alterar ou apagar. Importar notas antigas apenas por escolha explícita, inicialmente privadas.

## Consequências

Protocolo 108 e migração de banco. Título de 120 e texto de 4000 caracteres; sem HTML executável, anexos ou colaboração em tempo real por caractere. Compartilhamento revogado remove a entrada da visão atual, mas não pode retirar informação já lida. Diário de NPC permanece local; notas pessoais exclusivas do mestre e diários independentes da campanha ficam fora deste modelo.
