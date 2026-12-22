# 0285 – Interações das estatísticas do NPC

## Contexto

A Quadrone original (`83c6001a`) organiza traços e ações com menus, fixados, filtros e partições de colunas. A ficha React de personagem já usa os mesmos componentes. O bloco de NPC mantinha controles de execução, mas não toda essa organização.

## Decisão

As linhas publicadas usam menus e fichas de referência somente leitura, favoritos locais, fixados com apelidos e contadores, seções personalizadas e filtros por ativação/disponibilidade. A disponibilidade reflete os controles e recursos efetivos fornecidos pelo Host; não se inventam atividades nem alvos. A opção de edição abre o rascunho do bloco diretamente na linha autorizada. Exibir no chat usa a mensagem normal da mesa. A seleção e a organização não alteram o bloco publicado.

Jogo e edição compartilham busca, ordenação, seções e configuração de colunas do mesmo controlador. As seções nativas vazias continuam disponíveis para inserir traços e ações no rascunho. Fixados e favoritos são preferências locais por campanha, jogador e token; não são dados do compêndio.

## Consequências

Não se cria outro modelo de itens nem se simulam regras de Foundry. A edição e os gastos permanecem separados, com as verificações do Host existentes. Sem mudanças no protocolo ou no banco.
