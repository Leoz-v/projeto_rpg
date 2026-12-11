# 0163 — Facções persistidas

Guardar facções em JSON na campanha (até 30), com identidade, revisão, nome, lema, descrição, membros e relações. Os registros são públicos para todos os participantes; somente o mestre pode alterá-los. Patente é textual, renome inteiro de 0 a 10000, ambos por membro. Um personagem pode pertencer a várias facções. Não pressupor níveis de patente ou recompensas automáticas.

Relações aliada, neutra ou hostil são recíprocas e alteradas atomicamente, comparando as revisões das duas facções. Ausência de relação não significa neutralidade explícita. Remover personagem elimina sua associação; remover facção elimina referências em outras facções. Não usar dados privados de personagens para preencher a ficha.

Protocolo 112 e nova coluna JSON com valor inicial vazio. Sem facções secretas, NPCs como membros, reputação automática, diplomacia assimétrica ou regras de bastião nesta etapa.
