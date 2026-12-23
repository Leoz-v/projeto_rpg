# 0325 — Encontros a partir das tabelas aleatórias

## Contexto

As tabelas da nota 0324 escreviam o resultado só no chat. Para jogar "3 lobos", o mestre ainda criava token por token.

## Decisão

- **Preparar encontro:** uma rolagem com criaturas do compêndio ganha um botão no chat do mestre. Ele abre uma janela com a composição, o XP e a dificuldade para o grupo (nota 0129). O mestre muda as quantidades, tira, soma pela busca ou sorteia de novo antes de confirmar.
- **O Host põe o grupo no mapa** com `encounter.deploy`: tokens novos nas células livres mais próximas do centro da tela, os maiores primeiro, e um encontro salvo com eles. É tudo ou nada. Os tokens nascem ocultos por padrão, e o combate não começa sozinho.
- **A rolagem guarda as criaturas** (`tableOutcome`), só para o mestre. A janela não interpreta o texto do resultado.
- **Ambiente e níveis** são marcas opcionais da tabela, que filtram a lista. O arquivo de tabelas passa para a versão 2; os da 1 continuam entrando.

## Alternativas descartadas

- **Criar os tokens direto da rolagem:** o mestre perderia a chance de ajustar um sorteio injusto.
- **Usar os modelos de encontro (nota 0244):** eles pedem posições fixas e um encontro de origem, que um sorteio não tem.
- **Considerar as paredes ao achar lugar:** o mestre arrasta os tokens depois; o Host só evita sobrepor.

## Consequências

`PROTOCOL_VERSION` sobe para 276, sem migração do banco. Itens e moedas sorteados continuam como texto, até a etapa dos tesouros. O sorteio por orçamento de XP, para quando não há tabela, vem depois e usa a mesma janela.
