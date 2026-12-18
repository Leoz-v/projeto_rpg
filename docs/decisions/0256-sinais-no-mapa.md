# 0256 — Sinais temporários no mapa

## Contexto

Fora de combate, o grupo precisa indicar um ponto livre sem deslocar a câmera dos demais. Um sinal pode revelar uma posição sob névoa.

## Decisão

O mestre e os jogadores usam Ctrl ou ⌘ + clique no mapa 2D ou no chão 3D. O Host recebe `map.ping` em unidades de mundo, valida o mapa ativo, a ausência de combate e os tokens visíveis ao autor. O Host envia `MapPing` ao mestre e aos jogadores que enxergam a célula naquele instante. Cada tela projeta o ponto com a própria câmera e exibe o último sinal de cada autor por 1,8 s.

## Alternativas descartadas

Reaproveitar `combat.ping` exigiria um combatente e centralizaria a câmera. Guardar o sinal no estado permitiria que uma reconexão repetisse um aviso antigo.

## Consequências

O sinal dispensa revisão, patch e gravação. A versão 174 do protocolo exige a atualização conjunta do Host e dos jogadores. A ocupação considera a visão do autor para que uma recusa não denuncie um token oculto.
