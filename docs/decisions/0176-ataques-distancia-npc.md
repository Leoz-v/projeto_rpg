# 0176 — Ataques à distância de NPC

## Contexto
Armas comuns de NPC precisam usar o mesmo fluxo de ataque e respeitar o estoque de munição.

## Decisão
Protocolo 125. Modo opcional no ataque de inventário, derivação pelo tipo de arma, alcance normal/longo e desvantagens pertinentes. Selecionar uma unidade de munição compatível da raiz ou retirar a instância arremessada. Publicar o custo no mesmo conjunto de patches do ataque, depois da verificação de Sanctuary, inclusive se errar. Não inventar item no mapa nem recuperar munição automaticamente. Manter ataques e usos do bloco originais.

## Consequências
Atualizar clientes; não há migração. Munição dentro de recipientes precisa ir para a raiz antes do combate. Recarga, outras criaturas hostis adjacentes, percepção especial, mãos livres e economia de ações ficam com o mestre. Armas mágicas e maestria continuam fora do escopo.
