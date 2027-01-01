# 0405 — Pedestal e movimento das peças 3D

## Contexto

O pedestal liso da nota 0396 e o deslize da nota 0395 davam pouca sensação de levantar uma peça de mesa.

## Decisão

Na perspectiva e na ortográfica, o pedestal tem madeira com o acabamento dos dados, borda chanfrada e friso na cor do token. O retrato usa um encaixe metálico. A miniatura própria, a arte deitada e a vista de topo mantêm suas apresentações.

A peça levanta, inclina e pousa. Durante o arrasto, acompanha o cursor suspensa. Shift ao soltar mantém o posicionamento livre. Esc e o botão direito cancelam o arrasto.

## Alternativas descartadas

O impulso automático prejudicaria a colocação precisa. A simulação física completa da bandeja permitiria quicar para fora da célula escolhida.

## Consequências

A nota 0407 detalha o gesto e as rotas. A mesa calcula um único destino por peça e mantém as verificações de colisão e o fluxo de `token.move` do Host. A animação é local, respeita a preferência de movimento reduzido e não altera o protocolo. Quem observa a mesa vê a peça se deslocar após a confirmação.
