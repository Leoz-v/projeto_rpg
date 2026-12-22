# 0292 — Prévia de pacotes do Compendium Studio

## Contexto

O Compendium Studio exporta conteúdo convertido para o motor de regras, mas
seu manifesto v2 não é o arquivo de homebrew da nota 0247. Os identificadores,
suplementos, vínculos e assets exigem tratamento próprio.

## Decisão

Aceitar o manifesto v2 com o contrato documentado em
[importação de compêndios](../compendium-studio.md). A primeira etapa é uma
prévia somente para o mestre, executada em worker do processo main, que
confere estruturas, limites, caminhos, referências locais e schemas nativos.
Os suplementos e programas de automação não são enviados ao renderer.
Nenhum conteúdo é instalado, publicado ou executado nessa etapa.

## Alternativas descartadas

- Interpretar o manifesto como homebrew ou inserir os registros diretamente:
  faltam identidade persistente, resolução de vínculos e transação de pacote.
- Executar Foundry ou suas macros na mesa: incompatível com o motor declarativo.

## Consequências

A prévia distingue compatibilidade de schema de referências e automações.
O app não distribui conteúdo adicional. A instalação atômica, o índice de
pacotes, distribuição autorizada, integridade de bytes e automação são
etapas posteriores. Não há mudança de protocolo de rede nem migração.
