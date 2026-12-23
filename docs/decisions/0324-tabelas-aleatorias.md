# 0324 — Tabelas aleatórias da campanha

## Contexto

Um amigo que testou o app sentiu falta das tabelas de encontros, tesouros e itens que os livros trazem, para sortear na hora da sessão. O SRD 5.2.1 não tem tabelas de encontros por ambiente nem de tesouro, e o app só distribui conteúdo do SRD (princípio 6). O Compendium Studio já rola tabelas de pacotes importados, mas o mestre não tinha como criar as suas.

## Decisão

- **O mestre configura as tabelas**, e elas são dados da campanha dele, como o homebrew. Cada uma tem um dado e faixas; cada faixa dá de um a oito resultados: texto, criatura, item, moedas (com multiplicador) ou outra tabela.
- **O motor** tem o schema (`RandomTableSchema`), a rolagem (`rollRandomTable`), a conferência de furos e o conversor de texto (`convertRandomTable`). As tabelas encadeadas param em 5 níveis e 40 rolagens; uma tabela pode citar a si mesma, como as dos livros que mandam rolar de novo.
- **Colar e converter:** o texto colado vira faixas. Quantidades, moedas e nomes do compêndio são reconhecidos só quando a faixa inteira é entendida; senão ela continua como texto, sem perder nada. O mestre revisa antes de salvar.
- **Fora do compêndio não é erro:** a criatura ou o item guarda o nome escrito e, sem par no compêndio, sai como texto. O editor avisa.
- **Só o mestre recebe as tabelas** (`rollTables`, fora do snapshot e dos patches dos jogadores). O Host rola, e o resultado sai no chat pelo `tableResult` que já existia, em segredo por padrão.
- **Arquivo próprio** (`vtt-roll-tables`) para levar tabelas a outra campanha. Exportar uma leva junto as que ela cita. A importação é uma intenção só: entram todas ou nenhuma, com ids novos e sem substituir nada.
- **Tabelas prontas** (`src/shared/roll-table-starters.ts`), escritas para o app com criaturas e itens do SRD, servem de ponto de partida.

## Alternativas descartadas

- **Distribuir as tabelas dos livros:** não estão no SRD.
- **Um tipo novo no catálogo `content`:** as tabelas não têm rascunho e publicação, não vão para os jogadores e nenhuma ficha depende delas.
- **As tabelas dentro do arquivo de homebrew:** o envelope é fechado, e versões anteriores do app recusariam o arquivo inteiro.
- **Recusar criaturas e itens desconhecidos:** o mestre teria de cadastrar o livro todo antes de usar a primeira tabela.

## Consequências

`PROTOCOL_VERSION` sobe para 275 e o banco da campanha ganha a coluna `roll_tables_json`. O resultado ainda é lido no chat: transformar criaturas em tokens e itens em saque, com ambiente e faixa de nível, fica para as próximas etapas.
