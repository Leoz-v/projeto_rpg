# 0365 — Localização do editor de conteúdo

## Contexto
O formulário semântico e o editor gerado do Compêndio exibiam diversos identificadores de regras em inglês, especialmente em efeitos avançados, predicados, atividades e erros de validação do Zod. Alvos parametrizados de bônus exigiam interpretar códigos do motor.

## Decisão
Completar o vocabulário pt-BR a partir dos campos e alternativas dos schemas nativos. Usar os termos das fichas e distinguir opções cujo código tem significados diferentes (por exemplo, tamanho médio, armadura média e raridade lendária). Nomes e descrições do catálogo, textos importados, fórmulas, códigos internos e identificadores permanecem inalterados.

Alvos parametrizados com alternativas literais finitas viram seletores com títulos traduzidos; os valores enviados continuam os códigos nativos validados pelo motor. Padrões de texto livre não são restringidos. Exibir erros de validação em português, com o caminho localizado e número da linha de lista; a localização do Zod é restrita ao editor, sem configuração global.

## Alternativas descartadas
Traduzir os próprios campos serializados ou o conteúdo de referência, manter listas de regras paralelas ou trocar a configuração global do Zod.

## Consequências
Um teste de cobertura percorre os schemas dos editores e detecta novos rótulos sem tradução. A validação, persistência, protocolo, regras e autorização do Host não mudam.
