# 0160 — Recipientes físicos e inventário aninhado

## Contexto

O Tidy oferece ficha de recipiente, mas o Host só guardava itens e moedas no inventário principal.

## Decisão

Adicionar `inventory.containers` opcional ao JSON já persistido no SQLite. Ativar uma unidade física do inventário como recipiente, preservando a cópia e transferindo-a para uma hierarquia plana por `parentId`. Até 20 recipientes e quatro níveis; sem ciclos, instâncias duplicadas ou transferência entre personagens. O Host move quantidades e moedas atomicamente, compara a quantidade esperada, impede guardar equipamento vestido/sintonizado/vinculado e impede partir entradas com cargas. Para retirar os efeitos ativos e acesso a usos, os itens guardados saem da lista principal. Desativar só recipientes vazios na raiz.

O motor soma o peso dos conteúdos e das moedas, incluindo recipientes aninhados. Capacidades por peso para mochila, cesta, bolsa, saco e Bag of Holding; baú e barril usam aviso de volume manual. Bag of Holding pesa 5 lb, conteúdo sem peso externo e limite de 500 lb. Não permitir guardar itens extradimensionais em outro recipiente. O Host exige peso conhecido ao colocar conteúdo em recipientes com limite de peso. A interface usa a ficha Tidy para inspeção e um painel comum para transferências.

## Consequências

Protocolo 109. A coluna JSON de inventário existente guarda os novos dados, sem migração SQL. Compatibilidade com inventários antigos pela ausência do campo. Não simular volume, catástrofes extradimensionais, compartimentos do Handy Haversack, recipientes exclusivos de montaria ou ações de recuperação em combate; organização apenas fora de combate e transformação. O GM continua podendo arbitrar essas regras. A integração principal do Tidy requer recompilar a biblioteca.
