# 0299 — Troca explícita da revisão de pacote

## Contexto

Uma nova exportação pode corrigir arte ou regras mantendo as identidades
estáveis dos documentos. Desativar e ativar separadamente deixa um intervalo
com referências inválidas e pode perder conteúdo em uso.

## Decisão

O mestre confirma a troca após uma prévia das regras adicionadas, removidas,
alteradas e preservadas. O intent content.enable_package aceita
expectedRevision somente para substituir a revisão ativa da mesma origem.
O Host revalida a revisão esperada, os fragmentos, o catálogo prospectivo
e os vínculos em uma única transação. Ninguém executa scripts importados.

Nesta primeira etapa, a troca conserva os objetos existentes e bloqueia
mudanças ou remoções de regras em uso, inclusive referências transitivas e
blocos montados a partir de magias. Rascunhos e conteúdo publicado também são
protegidos. Edições homebrew publicadas continuam prioritárias. Mudanças
somente de arte não alteram as regras; arquivos anteriores e ambas as revisões
instaladas são preservados. A troca de regras durante combate ou ações
pendentes é recusada.

## Consequências

O protocolo passa a 268. Os jogadores recebem o descritor novo de maneira
atômica, carregam os fragmentos antes de derivar o estado e não recebem
suplementos. A troca para uma revisão anterior segue as mesmas verificações.
Migrações explícitas de mecânicas em uso, travas de dependências externas e
backup portátil permanecem etapas futuras.
