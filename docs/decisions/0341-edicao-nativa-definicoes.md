# 0341 — Edição nativa das definições nas fichas Quadrone

## Contexto

A nota 0234 colocou um formulário integral do schema na aba Progressão da ficha de item somente para leitura. Com espécies, antecedentes, talentos, classes, subclasses, magias e itens, essa aba passou a misturar descrição, propriedades, concessões e efeitos. A interface Quadrone já tem modos de edição e jogo, seções, abas e tabelas próprias.

## Decisão

A ficha React de definição da campanha abre em modo edição, na aba Detalhes. Nome e descrição são editados na própria ficha, os campos são organizados nas abas Descrição, Detalhes, Atividades, Progressão e Efeitos conforme o tipo de dado disponível, e as concessões por nível, concessões de classe/talento, partes de magia, efeitos e variantes usam tabelas expansíveis. A barra de revisão, validação, salvar, descartar, publicar e excluir acompanha todas as abas. Os erros indicam a aba correspondente e os campos aninhados continuam validados pelo schema. Modo jogo mostra a projeção e as declarações sem os controles de escrita. A consulta pública do Compêndio usa as mesmas tabelas de concessões e resolução nas fichas de origem e magia, sem acesso aos controles de edição.

A fonte é sempre a definição declarativa do motor, não a projeção do Tidy nem dados derivados. Reutilizar os campos tipados do schema para uniões, referências e estruturas aninhadas; nenhum campo existente fica inacessível. O Host continua recebendo `content.update` com revisão esperada, confirmação de mudanças publicadas e prévia do impacto nos inventários. A identidade da definição não muda. O editor existente de criaturas, armadilhas, perigos e aflições continua intacto. O editor simplificado de itens e seu fluxo de criação continuam disponíveis; Editar regras também abre as abas completas nos rascunhos, usando o mesmo contrato nativo.

## Alternativas descartadas

- Traduzir mecanicamente o modelo de avanço do Foundry para as concessões nativas: não há equivalência geral sem perder regras.
- Copiar formulários Svelte ou implementar todo o catálogo de efeitos de novo: a ficha é React e o schema já valida as declarações.
- Criar um tipo de item Renome ou inventar modificadores: o modelo nativo mantém renome como dado de membro de facção.

## Consequências

A nota 0234 é substituída quanto à organização visual da edição desses tipos, não quanto à validação e ao contrato do Host. Sem alteração de protocolo, banco ou motor de regras. Lacunas de paridade restantes: edição de arte e descrições alternativas quando existir suporte nativo, e integração de instalações/renome com os modelos já existentes. Não exibir campos de Foundry sem representação nativa. Refinamento das configurações aninhadas: [nota 0342](0342-configuracao-declaracoes-quadrone.md).
