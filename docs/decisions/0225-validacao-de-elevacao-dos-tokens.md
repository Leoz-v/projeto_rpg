# 0225. Validação de elevação dos tokens

## Contexto

O token fica à altura do terreno mais sua elevação. A caminhada já verifica paredes e desníveis, mas a elevação livre pelo proprietário não passava por essas regras.

## Decisão

Caminhar continua sendo um movimento horizontal, sem mudar a elevação do token. Para subir ou descer, o jogador escolhe **Voo** ou **Escalada** na HUD. O Host usa o deslocamento efetivo da ficha ou do bloco (incluindo forma, condições e efeitos de deslocamento) e valida a distância de cada pedido. O voo exige deslocamento de voo. A escalada exige uma parede física próxima, de altura conhecida, e usa o deslocamento de escalada ou metade do deslocamento a pé. Na vista 2D, o mestre pode indicar a altura ao desenhar ou usar **Editar altura** para alterá-la numa parede sólida ou de terreno existente. Zero remove a altura registrada. Portas, janelas e barreiras invisíveis não servem de apoio. As aplicações de Fly e Spider Climb concedem o deslocamento enquanto houver Concentração.

Um token escalando precisa manter apoio para continuar se movendo em altura sem voo. O token da montaria usa o próprio deslocamento e leva quem está montado. O mestre ainda pode reposicionar sem modo, inclusive abaixo da superfície. O protocolo passa a 160; ambos os lados precisam da versão atualizada. O banco não muda.

## Limites

A mudança não cria um contador de deslocamento por turno, simulação automática de queda ou passagem por cima de paredes. Paredes sem altura registrada, escaladas especiais e transições para tetos, interiores ou abaixo da superfície continuam sob adjudicação do mestre.
