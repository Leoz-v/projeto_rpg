# 0301 — Revisões de pacote com migração de itens

## Contexto

Uma revisão pode corrigir a definição de equipamentos já presentes na mesa,
sem que o mestre tenha de remover e recriar cada cópia. A migração de
itens publicados da campanha (nota 0248) já define os ajustes permitidos.

## Decisão

A troca de revisão pode migrar itens com identidade estável nos inventários
de personagens, NPCs, grupos e veículos, e nos estoques e modelos de
encontro. Reutiliza a reconciliação do motor com o catálogo prospectivo.
A prévia mostra o número de linhas e as mudanças por item; o mestre
confirma a impressão digital SHA-256 do plano, incluindo as cópias
originais e as operações previstas. O Host recalcula e recusa um plano
obsoleto. Fragmentos da nova revisão e todas as operações são aplicados
na mesma transação. Não se altera a definição homebrew prioritária.

Referências fora desses locais, dependências transitivas alteradas,
remoções e mudanças incompatíveis continuam bloqueadas. A confirmação
não autoriza perder uma criatura, uma ficha, uma magia guardada incompatível
ou um tipo de item. As regras de combate continuam as mesmas.

## Consequências

O protocolo passa a 270. As trocas sem migração continuam usando a
confirmação normal. Migrações de blocos de criaturas, escolhas de
personagem e demais mecânicas em uso ainda exigem implementação própria.
