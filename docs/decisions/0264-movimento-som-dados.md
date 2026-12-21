# 0264 - Movimento e som dos dados 3D

## Contexto

Cada participante pode preferir um ritmo e um volume diferentes. A física da bandeja é local e recebe somente os resultados visíveis para aquele participante. O chat já tem prazos próprios de revelação.

## Decisão

Guardar a preferência de animação, a força, a velocidade e o volume no renderer por campanha e jogador. Manter a velocidade e a força normais e o som desligado por padrão. A velocidade multiplica o tempo enviado ao worker. O passo de 1/120 s e o prazo de 4,5 s continuam fixos. Desligar a animação libera o chat e descarta a fila local.

O worker agrega os impulsos normais das faces em contato no primeiro passo de cada colisão entre dois corpos. A bandeja usa esses eventos para sintetizar os sons com a Web Audio API. O material do dado e a superfície atingida definem o timbre, o impulso controla a intensidade e a posição horizontal orienta o som estéreo. Há um limite de oito sons simultâneos. Uma saída de áudio indisponível deixa a animação seguir em silêncio.

## Consequências

Uma rolagem oculta para o jogador nunca entra na simulação dele. Cancelar a apresentação interrompe os sons. O modo de movimento reduzido também desativa o áudio. Nenhuma amostra externa é distribuída. A posição e o instante de uma colisão podem variar entre clientes, mas as faces registradas pelo Host permanecem as mesmas.
