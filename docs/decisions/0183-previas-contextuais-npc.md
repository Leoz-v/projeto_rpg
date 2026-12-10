# 0183 — Prévia contextual de testes de NPCs

## Contexto
A nota 0182 resolve os testes no Host, mas a conta só aparecia depois da rolagem.

## Decisão
Extrair a derivação sem RNG em `resolveNpcD20` e usá-la também na prévia dos seis atributos, seis salvaguardas, 18 perícias e iniciativa. A resposta IPC existente `npcDefenses` inclui opcionalmente a conta, modo, fontes de Vantagem/Desvantagem, dados adicionais, regras e lembretes, somente para o token autorizado. A prévia usa o snapshot visível local, com RNG indisponível; a execução continua com o estado completo e RNG do Host.

O renderer invalida as prévias em mudanças do token, outros tokens, personagens, combate e gabaritos. Os valores publicados continuam na ficha; indicadores e detalhes mostram a prévia. Não há mensagem de rede nova, mudança de banco ou versão de protocolo.

## Alternativas descartadas
Calcular regras no renderer duplicaria o motor; usar o estado não filtrado na prévia poderia revelar informação oculta. Rolar para obter a conta teria efeitos colaterais e consumiria RNG.

## Consequências
A prévia pode diferir da rolagem real por efeitos não visíveis, mudanças posteriores ou declaração manual. Durante a atualização, a conta fica indisponível, sem inventar modificadores. O chat segue como registro autoritativo.
