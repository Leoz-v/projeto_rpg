# 0390 — Notas da versão no repositório

## Contexto

O workflow `Release` criava o rascunho com as notas em branco, e o dono do repositório colava o texto à mão na página do GitHub.

## Decisão

As notas ficam em `docs/releases/X.Y.Z.md`, escritas no PR da versão junto com o número novo. O workflow cria o rascunho com esse arquivo e para antes dos builds se ele faltar ou estiver vazio. Um teste (`scripts/release-notes.test.mjs`) reprova o PR se as notas não existirem ou citarem outra versão. Publicar continua manual (nota 0048).

## Alternativas descartadas

- **Escrever as notas pela API depois da tag:** um `PATCH` sem `tag_name` desliga o rascunho da tag, e o texto não passaria por revisão.
- **Notas geradas pelo GitHub:** listam PRs, com termos internos, e não falam com quem joga.
- **Notas na mensagem da tag:** não aparecem no PR e não dá para corrigi-las sem refazer a tag.

## Consequências

- O texto é revisado antes da tag e fica no histórico do projeto.
- Rodar o workflow de novo reaproveita o rascunho e não sobrescreve as notas já editadas nele.
- Uma correção feita só na página do GitHub não volta para o arquivo.
