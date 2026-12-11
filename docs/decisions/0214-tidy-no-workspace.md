# 0214 — Tidy no workspace do VTT

> A separação como pacote local foi substituída por integração direta ao renderer na [nota 0215](0215-tidy-no-renderer.md).

**Contexto.** O Tidy Quadrone já é a ficha do VTT (nota 0118), mas a distribuição externa exigia duas alterações coordenadas, um build do fork e o pin do tarball no lockfile.

**Decisão.** Importar código, assets, testes, traduções, documentação e avisos do fork em `packages/tidy5e-sheet`, a partir de [`30104cc16db72e1992e1a1df212a418cdb2e1993`](https://github.com/MOTHblank/tidy-5e-sheets/commit/30104cc16db72e1992e1a1df212a418cdb2e1993). Manter a API e os imports `tidy5e-sheet` com um pacote privado `workspace:*`. O Vite do Electron compila as fontes e emite os assets locais sem URLs de fonte em `data:`. O lockfile é o da raiz; a suíte normal inclui os testes do Tidy. O instalador leva os avisos de licença do Tidy.

**Alternativas.** Manter o tarball externo ou copiar só o bundle: ambos continuariam separando as fontes do código que as consome.

**Consequências.** Não há sincronização de `dist-projeto-rpg`, script de atualização externa ou checkout vizinho. O repositório antigo não foi apagado nem alterado. A migração não muda o protocolo, os dados salvos nem as regras da mesa.
