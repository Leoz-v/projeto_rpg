# 0157 — Carga derivada do inventário

## Contexto

O catálogo fornece pesos em libras, inclusive por lote, mas as fichas não calculavam carga.

## Decisão

Derivar peso por unidade/pilha a partir das entradas resolvidas pelo motor; preferir peso explícito mágico ou usar o item base. Somar 50 moedas por libra, não duplicar o conteúdo dos pacotes e excluir itens fundidos à forma. Calcular capacidade com FOR derivada × 15 lb, fatores de tamanho do SRD, alterações de tamanho por efeito e Powerful Build da espécie original (fora de outra forma). Empurrar/arrastar/erguer usa o dobro da capacidade. Peso ausente não equivale a zero: o resultado é um limite inferior e só afirma excesso quando a soma conhecida já ultrapassa o limite.

## Consequências

Sem novos campos persistidos ou intents; a ficha derivada fornece `inventoryLoad` e pesos das linhas. Ambas as interfaces exibem os mesmos dados. Não impor bloqueio de movimento, penalidade opcional de encumbrance, nem atribuir peso a itens mágicos sem metadados. Sem modelo de armazenamento em contêineres/bolsas extradimensionais ou carga de montarias; todo inventário da ficha é tratado como carregado. O tamanho de mapa alterado manualmente não substitui o tamanho da ficha.
