# 0210 — Rolagens coletivas na ficha Tidy

## Contexto
A ficha de grupo Quadrone disponibiliza testes de atributo, salvaguardas e perícias. No VTT, as rolagens existentes são resolvidas pelo Host.

## Decisão
Adicionar `group.roll` (protocolo 155) com identificação e revisão do grupo, membros selecionados, alvo da rolagem, modo declarado e visibilidade. Somente o mestre pode executar. O Host valida todos os membros e suas fichas antes de rolar e produz as entradas normais de chat em uma única mudança de estado.

## Alternativas descartadas
Rolagens calculadas no renderer duplicariam regras. Enviar uma sequência de intents individuais permitiria aplicar parcialmente uma seleção que ficou obsoleta. Pedidos de rolagem aos jogadores, como no Foundry, exigem outro fluxo de protocolo.

## Consequências
A interface pode selecionar membros e usar a automação existente de perícias, salvaguardas e testes de atributo; o motor continua responsável pelas regras e dados aleatórios. Não há troca de atributo associado à perícia nem pedidos de rolagem aos proprietários neste incremento.
