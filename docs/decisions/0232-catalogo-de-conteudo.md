# 0232 — Catálogo de conteúdo de todos os tipos

## Contexto

A ferramenta de criação (nota 0231) precisa de uma base comum para todos os tipos do compêndio. O homebrew de itens guardava os rascunhos e os publicados em dois campos do estado (`itemDefinitionDrafts` e `publishedItemDefinitions`), gravados como JSON em duas colunas da campanha. A publicação aceitava só uma lista de perfis, até 20 itens de 4.000 caracteres. A lista também protegia o Host: o `DiceSchema` do motor aceita qualquer quantidade de dados, e um `9999d100` travaria a rolagem.

## Decisão

- **Um catálogo só, `content`:** um registro por UUID com `kind` (item, espécie, antecedente, talento, classe, subclasse, magia, criatura, armadilha, perigo, maldição/contágio), `status` (`draft` ou `published`), `revision` e a `definition` validada pelo schema do motor daquele tipo. No banco, uma linha por entrada na tabela `content`, como personagens e tokens: editar uma entrada não regrava o catálogo inteiro. A migração leva os itens das colunas antigas para a tabela, com o mesmo id, revisão e estado, e remove as colunas.
- **Travas gerais no lugar dos perfis:** id com prefixo `homebrew_`; até 256 KB por definição (a maior classe do SRD tem ~136 KB); 1.000 entradas e 4 MB no total; em qualquer campo, até 100 dados por expressão e termos fixos até 1.000. Um teste garante que todo o SRD cabe nessas travas.
- **Referências conferidas pelo Host na publicação e na edição de um publicado:** as magias, os itens base e as criaturas de um item; a classe de uma subclasse. Rascunhos podem apontar para o que ainda não existe. Cada tipo acrescenta as suas referências junto com o seu editor.
- **Intenções `content.create`, `content.update`, `content.publish` e `content.remove`**, só do mestre. `content.update` vale também para publicados (escolha do usuário, 14/12/2026): a ficha é derivada, então os personagens se recalculam. Os itens publicados seguem com a revisão de texto e a cópia (nota 0197) até a etapa dos itens. Publicado não se exclui.
- **As intenções `item_definition.*` continuam**, com os mesmos dados: a ficha do Tidy e a tradução de cada capacidade (notas 0187 a 0209) não mudam. `itemDrafts` e `publishedItems` devolvem os itens do catálogo no formato antigo para a interface.
- **Jogadores** recebem só as entradas publicadas, no snapshot e nos patches. O compêndio da campanha junta ao SRD todas as publicadas, por tipo; o Compêndio da mesa ganha pacotes da campanha para magias, criaturas, origens, classes e talentos e perigos, que aparecem quando têm alguma entrada.
- `PROTOCOL_VERSION` 165 e uma migração da campanha.

## Alternativas descartadas

- **Manter os perfis de publicação e criar outros para os tipos novos:** lento demais para classes e subclasses, e a ferramenta não conseguiria usar tudo o que o motor já entende.
- **Um campo de estado por tipo:** onze pares de campos, de intenções e de colunas com a mesma lógica.
- **Manter o catálogo num JSON único:** com centenas de entradas, cada edição regravaria tudo.
- **Mostrar ao mestre, antes de salvar, quais fichas uma edição afeta:** fica para o primeiro editor de tipo de personagem (espécies), onde a pergunta faz sentido.

## Consequências

- Itens antes recusados pela lista de perfis agora publicam, desde que caibam nas travas gerais e o motor os aceite. A interface de itens continua oferecendo os mesmos modelos.
- O catálogo trafega no estado da mesa; o envio em partes (nota 0227) cobre o tamanho máximo.
- Os editores de cada tipo (próximos PRs da nota 0231) usam estas intenções.
