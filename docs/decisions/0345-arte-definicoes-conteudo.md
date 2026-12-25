# 0345 — Arte própria das definições nativas

## Contexto

A nota 0343 conservou as imagens do catálogo importado, mas a definição criada na campanha não tinha uma referência de imagem própria (nota 0344). A seleção de arte nas fichas Quadrone é um controle da definição e não uma regra de D&D.

## Decisão

O registro de conteúdo pode conter um hash SHA-256 de imagem, fora da definição do motor. O GM escolhe a imagem pelo importador nativo e confirma junto com as alterações da definição; descartar não muda o registro. A atualização revisionada `content.update` aceita o hash opcional ou `null` para removê-lo; omissão preserva a arte. O Host valida a imagem já importada (inclusive SVG seguro), recusa hash ausente ou mídia incompatível, preserva a revisão e não recalcula regras/inventários quando apenas a imagem muda.

A referência entra nos assets da visão filtrada: rascunhos não autorizam download por jogadores. Após publicar, a imagem própria tem precedência sobre a arte de pacotes na biblioteca e nas projeções já decoradas (fichas, magias e inventários). O fork de um item conserva a imagem. O banco já persiste o registro JSON; os registros antigos continuam válidos.

## Alternativas descartadas

Não guardar URLs arbitrárias no motor ou em arquivos locais da interface, não alterar pacotes instalados, nem carregar arquivos remotos. O formato de intercâmbio de regras Homebrew continua somente regras; esta etapa não cria um novo formato portátil de exportação de arte.

## Consequências

Protocolo 287. Validação e persistência da referência reutilizam o sistema de assets. A edição de nome, descrição e mecânica permanece independente da arte. Não há alteração das regras do motor.
