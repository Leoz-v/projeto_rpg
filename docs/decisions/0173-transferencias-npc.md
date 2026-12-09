# 0173 — Transferências de NPC

## Contexto
O inventário por token precisa permitir saque e distribuição sem criar ou apagar itens arbitrariamente.

## Decisão
Protocolo 122: ações `actor.transfer` e `actor.coins` do inventário de NPC, exclusivamente pelo mestre, entre NPCs independentes ou NPC e personagem. Reutilizar as primitivas de transferência, validar revisões dos NPCs e quantidades da origem e publicar patches atômicos. Apenas raízes, fora de combate e transformação. Nenhuma mudança na persistência.

## Consequências
Clientes precisam atualizar. Itens equipados ou guardados precisam ser liberados antes de transferir. Ações de combate e efeitos de equipamento de NPC continuam fora do escopo.
