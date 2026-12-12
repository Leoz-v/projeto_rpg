# 0221. Compêndio da mesa

## Contexto

A ferramenta Homebrew criava itens, mas a consulta ao SRD ficava espalhada pelos seletores de ficha, inventário e mapa. O mestre e os jogadores precisam consultar as duas fontes sem alterar a campanha.

## Decisão

O Compêndio abre em uma biblioteca de pacotes organizados por fonte e tipo, com contagem de entradas. A busca pode ser global ou limitada ao pacote aberto. A busca global oferece filtros de categoria e fonte. Inclui o SRD 5.2.1 e os itens publicados da campanha. A seção Homebrew é exclusiva do mestre e reutiliza o fluxo de criação, edição, publicação e cópia. Os seletores de uso em ficha e mapa permanecem onde estão.

Inspirado na distinção entre fontes do [Foundry](https://foundryvtt.com/article/compendium/) e na consulta em biblioteca do [Forge](https://github.com/ForgeVTT/forge-compendium-browser). Não importamos módulos, livros, nem código dessas ferramentas.

## Consequências

A pesquisa paginada usa IPC local; o compêndio completo continua no processo main. As entradas da campanha vêm do catálogo publicado, nunca dos rascunhos. Não há mudanças no protocolo de mesa, no banco de dados ou nas permissões de edição.
