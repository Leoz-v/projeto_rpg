# 0286 - Proficiência e atributos de perícias do NPC

## Contexto

A ficha Tidy permite configurar o nível de proficiência e o atributo de cada perícia. O bloco nativo só aceitava o total publicado; o ícone não representava treinamento.

## Decisão

Guardar declarações opcionais de proficiência (0, 0,5, 1 ou 2) e atributo no bloco. Não inferir treinamento dos totais SRD existentes. Um total publicado (inclusive zero) tem prioridade; sem ele, o motor deriva o total do atributo e do ND. Usar o mesmo cálculo para a prévia, as rolagens e perigos, preservando o bônus da forma nas transformações. O editor altera somente o rascunho de variante.

## Consequências

Protocolo 257, sem migração SQL: as declarações vivem no JSON do bloco. A percepção passiva publicada permanece independente. A ficha mostra o ícone de treinamento declarado, sem inventar proficiência para blocos anteriores.
