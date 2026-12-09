# 0161 — Grupos de personagens persistidos

## Decisão

Guardar grupos de personagens (até 20, até 50 membros por grupo) como JSON na campanha, com nome, descrição, revisão e estoque. São registros públicos para os participantes da mesa; somente o mestre altera. Membros podem participar de mais de um grupo. Remover personagem retira sua associação, sem apagar estoque. Exclusão de grupo exige estoque vazio.

Transferências entre o estoque e inventário principal de um membro são atômicas; comparar revisão e quantidade/saldo. Preservar variantes, cargas e identidade de cópias; não transferir equipamento ativo nem recipientes ativados, não permitir organização durante combate/transformação. Estoque representa carga não atribuída a um portador; não fornece bônus nem recursos ativos. Descanso coletivo usa os membros atuais no mesmo fluxo autoritativo de descanso curto/longo.

## Consequências

Protocolo 110, migração SQL com objeto vazio. Sem criação automática de saque, negociação direta por jogadores, NPCs no grupo, distribuição automática ou simulação de transporte do estoque. O mestre decide onde o estoque se encontra. Bastiões e veículos não fazem parte desta etapa.
