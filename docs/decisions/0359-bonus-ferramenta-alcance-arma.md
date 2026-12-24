# 0359 — Bônus próprio da ferramenta e alcance explícito da arma

## Contexto

As abas `ItemToolDetailsTab.svelte` e `ItemWeaponDetailsTab.svelte` da referência Tidy Quadrone (commit `37992034572c9e3fad13cd12cd8905af092f7b5c`) oferecem bônus adicional do teste de ferramenta e alcance corpo a corpo. O VTT calculava apenas os bônus gerais e o alcance de 5/10 ft derivado da propriedade reach.

## Decisão

- A ferramenta pode declarar `checkBonus`, inteiro entre −20 e +20. Somado uma vez ao teste daquela ferramenta (inclusive se associado à perícia); não altera perícias, treinamento, outros testes nem fórmulas de vantagem. Personagem e NPC usam o mesmo valor validado pela definição, com uma parcela identificada na conta.
- A arma corpo a corpo pode declarar `reach`, múltiplo positivo de 5 ft, até 500 ft. Substitui (não acumula com) o padrão 5/10 ft. O alcance à distância das armas arremessáveis permanece independente. A ficha de personagem, o ataque de NPC e o resumo de catálogo aplicam a mesma regra.
- O editor nativo de definição e as projeções das fichas de item exibem os novos campos. Como nas demais regras de item, uma definição publicada não tem suas mecânicas alteradas por mera edição de metadados; usa-se o fluxo nativo de rascunho e publicação. Documentos legados sem os campos mantêm o comportamento anterior.

## Alternativas descartadas

Não interpretar fórmulas arbitrárias Foundry (o motor usa bônus declarativo limitado), não transformar bônus de ferramenta em efeito geral do personagem e não somar dois alcances à propriedade reach. Não criar parâmetros fictícios de UI sem uso real pelo Host.

## Consequências

As definições personalizadas passam a controlar testes e distância máxima validados pelo Host; dados existentes são compatíveis pela ausência opcional dos campos. Alteração do schema compartilhado exige incremento de protocolo no lote de integração.
