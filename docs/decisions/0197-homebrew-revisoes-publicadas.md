# 0197 — Revisões seguras de definições publicadas

## Contexto
Itens homebrew publicados eram totalmente imutáveis para preservar inventários, cargas e efeitos associados ao ID. O mestre precisa corrigir texto e criar versões mecânicas sem quebrar instâncias em uso.

## Decisão
Permitir revisão descritiva com controle otimista de revisão, validação de publicação e autorização do mestre. Preservar o ID nativo e todas as regras. Para revisão mecânica, copiar a definição para um rascunho privado de nova identidade; publicar sob o fluxo existente. Não migrar ou excluir instâncias automaticamente. O catálogo novo invalida os caches existentes.

## Consequências
Protocolo 143, sem migração. Revisões de texto são visíveis aos jogadores; cópias não são visíveis antes da publicação. Ambas respeitam limites de catálogo e concorrência. Testes de autorização, revisão obsoleta, preservação de inventário, cache, privacidade e fluxo Tidy. Alterações mecânicas em uma mesma identidade permanecem deliberadamente fora do escopo.
