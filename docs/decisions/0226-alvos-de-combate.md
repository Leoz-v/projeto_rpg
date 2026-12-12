# 0226 — Elegibilidade de alvos no combate

## Contexto

A mira sincronizada rejeita tokens não detectados, mas ataques, salvaguardas e efeitos de magia aceitam IDs independentemente da mira.

## Decisão

Validar os IDs de alvos indicados pelo cliente com a mesma detecção do estado filtrado, no momento da execução, antes de Sanctuary, rolagens e efeitos. A origem em token restringe ao seu mapa; a origem em personagem restringe aos mapas em que possui token, ou ao mapa ativo se ainda não possui token. Salvaguardas sem origem espacial usam o mapa ativo. O mestre mantém o override manual, inclusive para ataques contra posições presumidas e áreas que atingem criaturas não detectadas. A detecção por outros sentidos continua válida; não confundir percepção com visão exigida por regras específicas.

## Alternativas descartadas

Confiar na mira sincronizada ou em IDs que o cliente conhecia anteriormente; aceitar IDs ocultos só por serem parte de uma magia de área.

## Consequências

Não há alteração no formato do protocolo. A resolução automática de áreas sobre criaturas não detectadas e regras específicas de visão de cada magia ficam para trabalho próprio; o mestre pode resolvê-las manualmente. Ataques pendentes também revalidam o alvo antes de gastar inspiração.
