# 0364 — Edição direta e apresentação de itens

## Contexto
A nota 0362 deixou dois caminhos de edição para itens no Homebrew, inclusive a ficha limitada de modelos antigos. Campos físicos simples exigiam inclusão de propriedades antes de digitar; o inventário agrupava pelo tipo interno, e as mensagens de item não recebiam o cartão de regras usado por magias.

## Decisão
Todo rascunho abre o mesmo editor nativo de definições, com nome, descrição e campos físicos diretamente editáveis, valor e moeda juntos, dano e alcance em pares, propriedades da arma em caixas de seleção e seções compactas. Campos dependentes aparecem quando pertinentes, ou se contêm dados/erros que precisam ser corrigidos. Limpar um campo opcional o remove, não registra zero. Salvar/descartar e publicar permanecem revisionados; o atalho de revisão textual de publicado abre a aba Descrição do mesmo editor e mantém a confirmação de mudança publicada.

A consulta de itens publicados no Homebrew reutiliza a projeção e os resumos do Compêndio. Mensagens com prefixo Item usam o cartão de regras do chat, com prosa segura formatada e recolhimento, sem interpretar HTML ou alterar autor/visibilidade. A identificação continua respeitando o texto autorizado de cada cópia.

No inventário do personagem, classificar consumíveis, saque, armas e armaduras pela projeção visível da instância, mostrar categoria/subtipo, raridade e reservas efetivas, e expandir a descrição da cópia. A seleção do inspetor pertence à aba, não à tabela de categoria: mover a mesma instância entre seções não fecha a ficha. A cada renderização exige uma entrada visível atual, sem cache de mecânica.

## Alternativas descartadas
Manter o editor parcial legado como caminho padrão, usar texto bruto no chat ou inferir categorias de itens não identificados.

## Consequências
O fluxo usa React e os contratos de conteúdo e inventário existentes. Nenhuma alteração de schema, protocolo ou banco. As definições publicadas continuam validadas pelo Host; não se altera a permissão de edição de cópias.
