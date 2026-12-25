# 0346 — Revisão final das fichas de definição Quadrone

## Contexto

A comparação final com o Tidy fixado em `37992034572c9e3fad13cd12cd8905af092f7b5c` mostrou um erro real na configuração de efeitos: a união discriminada interna de proficiências do Zod não era expandida, e a seleção não distinguia as categorias que compartilham o mesmo tipo. Na consulta, todos os campos `id` eram omitidos, inclusive referências de regra, e os campos desconhecidos de instância eram exibidos como se fossem propriedades de definição.

## Decisão

Expandir apenas ramos de união sem objeto próprio e escolher a variante considerando os discriminadores constantes adicionais. Mostrar categorias de proficiência distintas, referências reais e identificadores semânticos; nomes de proficiências, munição e itens base reutilizam o catálogo autorizado. Não alterar a validação do Host nem restringir IDs livres de proficiência. Remover campos sem valor apenas na consulta nativa, preservar zero/falso e esconder abas não representadas. Usar o renderer seguro da biografia para prévia/consulta da descrição. A bugiganga explicitamente declarada ganha a ficha Saque; demais `gear` não recebem classificação fictícia.

## Alternativas descartadas

Não duplicar regras, não criar documentos Foundry, não supor proficiência, saldo ou identificação de instância, nem inferir uma categoria de saque para todo equipamento. Não acrescentar schemas para preencher lacunas sem equivalente nativo.

## Consequências

Somente renderer; protocolo e persistência permanecem inalterados. A matriz [de paridade](../item-definition-sheet-parity.md) documenta o que existe e o que não tem equivalente. Testes do schema e um fluxo Electron de mestre/jogador exercitam a seleção, edição, publicação e consulta de proficiência.
