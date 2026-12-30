---
name: release
description: Prepara uma versão nova do app (versão, tag, rascunho e notas) e para antes de publicar.
argument-hint: X.Y.Z
disable-model-invocation: true
---

# Versão nova: $ARGUMENTS

Siga "Como sai uma versão nova" do `CONTRIBUTING.md`, que é a fonte da verdade. Leia essa seção antes de começar. Só o dono do repositório cria releases. Se a versão não foi informada, proponha uma (SemVer) e confirme com o usuário.

## 1. PR da versão

1. Confira que a árvore está limpa e a `main` atualizada, e que a CI do último commit da `main` está verde.
2. Compare com a última tag: `git log --oneline --merges vANTERIOR..origin/main`. Veja também se mudaram `PROTOCOL_VERSION` e as migrações em `src/main/db/`.
3. Na branch `chore/release-X.Y.Z`, mude a `version` do `package.json` e escreva as notas em `docs/releases/X.Y.Z.md` (veja abaixo). Nada mais. Commit `chore: release X.Y.Z`, push e PR.
4. Mostre as notas ao usuário, para ele ajustar no PR. Pare e espere o merge.

**Notas:** em português, para jogadores, no formato do arquivo da versão anterior: aviso de compatibilidade no topo, "Novidades" por área, "Melhorias e correções", "Instalação" e o link de comparação. Descreva o que muda para quem joga, sem PRs nem termos internos.

- Mudou o `PROTOCOL_VERSION`? Avise que todos precisam atualizar juntos.
- Há migração no banco da campanha? Avise que as campanhas são convertidas ao abrir, com backup, e não abrem mais na versão antiga.

## 2. Tag

1. Com o PR mergeado, atualize a `main` e confira que o `package.json` tem a versão certa.
2. Peça a confirmação do usuário e só então rode `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. Acompanhe com `gh run watch <id> --exit-status` em segundo plano. Leva de 8 a 16 minutos.

## 3. Rascunho

1. Espere o job `check` ficar verde.
2. `gh release view vX.Y.Z --json isDraft,assets`: tem de ser um rascunho com exatamente 7 arquivos: o `.exe`, o `.exe.blockmap`, o `.AppImage`, `latest.yml`, `latest-linux.yml` e os dois `sourcemaps-*.tar.gz`.
3. Confira que as notas do rascunho são as do arquivo (`gh release view vX.Y.Z --json body -q .body`). Para corrigir, o usuário edita pela página do GitHub: um `PATCH` pela API sem `tag_name` desliga o rascunho da tag.

## 4. Publicar

**Não publique.** Entregue o link do rascunho e o resultado da conferência; quem publica é o usuário.
