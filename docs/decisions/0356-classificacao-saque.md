# 0356 — Classificação nativa de itens de saque

## Contexto

A aba ItemLootDetailsTab da referência Tidy Quadrone usa a taxonomia configurada pelo sistema D&D5e (tipo, subtipo quando disponível, raridade, quantidade, peso, preço e propriedade mágica). A configuração de referência lista arte, equipamento, gema, bugiganga, material, recurso, mercadoria e tesouro. O VTT só distinguia bugigangas numeradas do restante dos equipamentos. Referências: Tidy 37992034572c9e3fad13cd12cd8905af092f7b5c; [configuração D&D5e](https://github.com/foundryvtt/dnd5e/blob/master/module/config.mjs).

## Decisão

`lootType` opcional em equipamento e item maravilhoso mágico sem base ou consumo, com oito categorias; `lootSubtype` opcional, texto curto definido pelo autor, não um subtipo arbitrário de documento Foundry. Saque mundano aceita raridade narrativa sem se tornar mágico; saque mágico usa raridade e efeitos do próprio item maravilhoso. A classificação é apresentada na ficha nativa da definição e da instância, nos custos/peso existentes e no índice do Compêndio; filtro de categoria combina com tipo físico e raridade. Modelos iniciais de saque mundano e mágico disponíveis na criação do Homebrew. O Host valida e publica a mesma definição, sem mudar preços, quantidades, efeitos, sintonização ou valor de venda de cópias. Itens antigos não são classificados por nome; bugigangas numeradas permanecem saque do tipo bugiganga na falta de declaração. Itens não identificados não projetam categoria de saque, subtipo ou raridade verdadeira na ficha da instância.

## Alternativas e limites

Não se cria um sexto tipo físico de equipamento que duplicaria inventário, comércio ou carregamento de recursos; serviços, veículos e montarias não são saque. Não se inventam tabelas ou valores de tesouros, nem se importa automaticamente conteúdo de outros livros. O atributo mágico segue a definição real do motor. O subtipo é descritivo e não cria regras arbitrárias.

## Consequências

Protocolo 297. Campos opcionais no JSON existente; nenhuma migração de banco. Conteúdo portátil nativo valida os mesmos campos.
