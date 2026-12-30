# 0386 — Ferramentas para o trabalho repetido

## Contexto

Três rotinas se repetem no projeto. Escolher o número da nota e do protocolo já causou várias renumerações, porque os PRs abertos não aparecem na `main`. As verificações de cada tarefa produzem saídas longas, que gastam o contexto do assistente. E cada versão segue o mesmo roteiro do `CONTRIBUTING.md`.

## Decisão

- **`pnpm next-numbers`:** lê a `main` e os PRs abertos (pelo `gh`) e mostra os próximos números livres e quem reservou os outros.
- **`pnpm check:changed`:** compara com a `main` e roda o typecheck, o lint dos arquivos alterados e os testes que dependem deles (`vitest related`). Mostra uma linha por verificação e o fim da saída só quando falha. Mudou dependência ou configuração, ou mais de 150 arquivos: roda todos os testes.
- **Skill `/release`** (`.claude/skills/release/`): segue o roteiro da versão. Só roda quando o dono a chama e para antes de publicar.

## Alternativas descartadas

- **Reservar números num arquivo do repositório:** seria mais um ponto de conflito entre PRs.
- **Hook que roda as verificações a cada edição:** o typecheck leva cerca de um minuto; travaria o trabalho.
- **Skill para criar funcionalidades:** cada uma é diferente, e os guias já trazem as regras.

## Consequências

- `check:changed` não substitui a CI: o lint só vê os arquivos alterados, e os testes de ponta a ponta ficam de fora.
- `next-numbers` só enxerga o que já foi enviado num PR. Dois PRs abertos ao mesmo tempo ainda podem colidir; a CI continua acusando notas duplicadas.
