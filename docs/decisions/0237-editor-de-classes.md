# 0237 — Editor de classes

## Contexto

Classes são o próximo tipo da ferramenta de criação (nota 0231), depois de espécies, antecedentes e talentos (notas 0234 e 0235). O motor já trata as classes de forma genérica. A conjuração, os espaços de magia, as magias preparadas, as escolhas de subclasse e as listas de magias vêm dos dados. Só a preparação do Druida e do Mago depende do identificador da classe. Três pontos pediam ajuste:

- O Bruxo do SRD tem 140 KB (as invocações). O formulário criava os campos de todos os itens de lista, inclusive os recolhidos.
- As magias preparadas são 20 números (um por nível). Como lista comum, viravam 20 itens recolhíveis.
- As listas de magias das escolhas (`pick: 'spell'`, `known_spell`) não eram conferidas. Na classe, o Host também só conferia as concessões por nível, sem as da primeira classe e as de multiclasse.

## Decisão

- **Um PR só para classes**, com o mesmo formulário gerado do schema: o Dado de Vida vira um seletor (6, 8, 10 e 12). A ficha do Tidy, só para leitura, mostra o Dado de Vida, os atributos primários (com "e" ou "ou", conforme a regra de multiclasse) e a progressão e o atributo de conjuração.
- **Itens de lista criados ao abrir:** os campos de um item recolhido só existem com ele aberto. Um item com erro abre sozinho. O Bruxo inteiro abre em menos de 0,3 s.
- **Lista de números de tamanho fixo vira uma grade** de campos (1º a 20º).
- **O Host confere as listas de magias** ao publicar e ao editar um publicado, em todos os tipos com concessões. Cada lista precisa ser uma classe do SRD ou publicada na campanha. Uma classe também pode usar a própria lista, preenchida depois pelas magias homebrew que a citarem. A conferência da classe passa a incluir `startingGrants` e `multiclassGrants`.

## Alternativas descartadas

- **Dividir classes em dois PRs** (dados básicos e progressão): o formulário genérico já cobre a progressão. Faltavam só a grade e a criação ao abrir.
- **Um campo próprio para a lista de magias da classe:** as escolhas de magia já declaram as listas. Uma classe homebrew pode usar a do Mago ou a própria.
- **Paginar os níveis:** criar os campos ao abrir já resolve o tamanho sem mudar a navegação.

## Consequências

- O jogador vê as classes publicadas na criação de personagem e na subida de nível. Editar uma classe publicada recalcula as fichas (ex.: o Dado de Vida muda os PV).
- A preparação diária do Druida e o grimório do Mago continuam presos às classes do SRD. Uma cópia homebrew prepara como as outras classes.
- Sem mudança de protocolo nem de banco.
