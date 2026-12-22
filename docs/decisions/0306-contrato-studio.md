# 0306 — Contrato de exportação do Compendium Studio

O hash do bundle varia com a ferramenta de build e o exportador. Para
identificar os schemas usados na conversão, a extensão v1 fixa a árvore Git
de `packages/rules-engine/src/schemas`. O Studio incorpora o cabeçalho e as
funções de identidade e resumo de `src/shared/studio-contract.ts` ao gerar
o conversor. O build confere a árvore e recusa schemas locais modificados.
Uma atualização do alvo exige rever a compatibilidade e regenerar as fixtures.

Preservamos o manifesto v2 sem extensão para livros já exportados. Uma extensão
parcial, desconhecida ou com origem divergente gera erro. O SHA-256 do conteúdo
é verificado antes da importação. A validação nativa e a revisão local continuam
independentes. Reaproveitar o hash do bundle como versão de schema impediria
atualizações compatíveis do exportador.

Os exemplos sintéticos cobrem os tipos, uma dependência, referências, variantes
de imagem, automação inerte e uma coleção vazia. A extensão é local aos arquivos
de importação. O protocolo da mesa e os bancos permanecem inalterados.
