# 0407 — Arrasto das peças e rotas da régua

## Contexto

A peça parecia recomeçar o movimento ao soltar o mouse. A régua já media linhas com curvas, mas só o mapa 2D tinha um planejador e o estado sincronizado trazia apenas a posição final.

## Decisão

O arrasto levanta a peça conforme o gesto. A base atrasa um pouco nas mudanças de direção e a inclinação se dissipa quando a mão para. A soltura conserva a pose e termina no destino do ponteiro, com o encaixe habitual da grade. A velocidade não altera o destino.

Em ambos os mapas, uma linha da régua iniciada sobre uma peça controlada já planeja o movimento dela, mesmo sem seleção. A distância acompanha o ponteiro e soma todos os trechos. Shift adiciona curvas. O jogador pode desfazer, cancelar ou confirmar até 16 destinos pelo botão ou pela tecla Espaço. Uma linha iniciada fora das peças controladas e o modo Raio servem apenas para medir. O Host continua validando uma única intenção `token.route`. Quem desenhou guarda os pontos até a confirmação e vê a peça passar por cada um. Na perspectiva e na ortográfica há um salto por trecho e uma breve pausa no chão.

## Alternativas descartadas

Enviar um movimento por ponto perderia a validação da rota inteira. Compartilhar os pontos medidos poderia revelar trajetos sob a névoa.

## Consequências

As regras e a visão já usam a posição confirmada durante a animação. Os demais participantes continuam vendo o deslocamento até a posição recebida. Em circuitos fechados, a resposta de sucesso inicia o movimento local mesmo sem mudança de posição. A preferência de movimento reduzido dispensa a animação.
