# 0362 — Controles integrados e apresentação das fichas de item

## Contexto
A revisão de `Tidy5eItemSheetQuadrone` na referência fixada (37992034572c9e3fad13cd12cd8905af092f7b5c) encontrou diferenças de navegação, aparência e legibilidade após as mudanças 0341–0361. A mesma apresentação deve atender a definição do Compêndio, cópia possuída, personagem e NPC.

## Decisão
Controles da cópia (quantidade, equipamento, sintonia, usos e aparência) aparecem em Detalhes, em vez de ocupar a descrição; cópias ocultas conservam só as ações permitidas sem abrir detalhes. As informações físicas do cabeçalho levam ao campo de Detalhes, o nome permite cópia e a arte identificada tem acesso direto ao editor. As preferências de abas determinam ordem e visibilidade em consulta, preservando acesso aos campos exigidos no editor e nas ações de uma instância; não tornam abas não autorizadas acessíveis. A identidade da cópia inspecionada, a aba escolhida e o modo explícito de edição de inventário do dono sobrevivem à atualização assíncrona do bloco de NPC quando muda a revisão do inventário; a ficha continua exigindo o bloco mecânico atual e o controle do token.

A prosa compartilhada oferece títulos em mais de um nível, parágrafos, listas, citações, separadores, ênfase, atalhos e prévia. Seções de descrição são recolhíveis, permanecem abertas durante edição e conservam as ações de cópia/compartilhamento. O renderizador de referências mantém marcadores de rolagem autorizados dentro de formatação. Efeitos de itens e atores usam descrições e valores localizados do mesmo modelo declarativo, sem imprimir JSON de regras na ficha. O editor conserva os dados e IDs reais.

O dono autorizado de personagem pode alterar a aparência **de suas cópias identificadas**, inclusive dentro de recipientes. Identificação e alterações mecânicas continuam com as permissões existentes; estoques coletivos e NPC permanecem exclusivos do mestre para apresentação. O Host valida a propriedade e a revisão; o servidor exige upload recente ou acesso autorizado à imagem, como no retrato. Esta decisão amplia a autorização de aparência da nota 0358, sem alterar o schema do intent.

## Alternativas descartadas
Editor HTML livre ou dependência do sistema de documentos do Foundry, controles cosméticos que alterem a definição compartilhada e edição de identificação pelo jogador.

## Consequências
Fichas de consulta e edição reutilizam controles React existentes. Dados, regras, IDs e saldo da instância permanecem preservados; não há alteração do protocolo nem migração de banco.
