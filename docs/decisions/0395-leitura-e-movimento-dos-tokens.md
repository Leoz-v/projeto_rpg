# 0395 — Leitura e movimento dos tokens

## Contexto

As condições apareciam por extenso acima do token, numa linha que invadia os vizinhos. A barra de PV não mostrava o quanto já foi perdido, a elevação cobria o retrato e, com o mapa afastado, os nomes viravam borrões. Quando alguém movia um token, ele saltava para o destino, e era fácil perder de vista quem tinha andado.

## Decisão

- **Marcas:** cada condição vira um ícone, os mesmos da ficha. Efeitos de magia e temporários se reúnem num ícone só, com a quantidade. O que não cabe na fila vira "+N", e a dica do mouse lista tudo por nome, no 2D e no 3D (`canvas/token-marks.ts`).
- **Barra e etiquetas:** a barra mostra o trecho perdido, e a elevação do 2D fica numa etiqueta na beirada do token. No 2D, o nome some quando ficaria pequeno demais para ler, menos no token selecionado e no da vez.
- **Movimento:** `canvas/token-glide.ts` desliza o token até a posição confirmada pelo Host, em até 0,48 s. É só aparência: visão, névoa, regras e a área de clique já usam o destino. Movimento reduzido, troca de mapa, teletransporte e distâncias acima de 12 células colocam o token direto no lugar.

## Alternativas descartadas

- **Um ícone por magia:** não há arte própria para cada efeito, e a fila ficaria longa.
- **Número de PV na barra:** ilegível no zoom comum; fica no menu do token.
- **Animar no Host, passo a passo:** encheria a rede e atrasaria as regras.

## Consequências

- O deslize é em linha reta: uma rota com curvas confirmada de uma vez não mostra os desvios.
- O teletransporte é reconhecido pela animação dele. Com os efeitos do mapa reduzidos ou desligados, um teletransporte curto também desliza.
