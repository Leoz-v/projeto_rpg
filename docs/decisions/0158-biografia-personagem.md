# 0158 — Biografia privada do personagem

## Contexto

A ficha Tidy guardava biografia e personalidade somente no navegador. Os textos podem conter segredos de campanha e não devem ser publicados para todos.

## Decisão

Adicionar `CharacterBiographySchema` e o intent `character.biography` com alterações por campo e texto esperado. Validar limites (120 caracteres para atributos físicos, 4000 para textos longos), campos permitidos e ausência de duplicatas. O Host exige dono ou mestre e compara todos os valores antes de aplicar a alteração atômica. Omitir biografia nos snapshots e patches enviados a terceiros. Persistir em uma nova coluna JSON com valor inicial vazio no SQLite.

## Consequências

Protocolo 107; atualizar todos os clientes. Migração de banco não altera os demais campos. Biografias antigas do navegador só são importadas por escolha explícita; não copiar dados locais automaticamente. Não adicionar texto privado à ficha limitada. Diários têm requisitos distintos e serão tratados separadamente.
