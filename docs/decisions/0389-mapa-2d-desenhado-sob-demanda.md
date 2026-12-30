# 0389 — Mapa 2D desenhado sob demanda

## Contexto

O PixiJS redesenha a tela a cada quadro, mesmo sem mudança. Sem aceleração de vídeo, como na CI, um mapa 2D parado levava cerca de 60 ms por quadro, em cada janela aberta. Os testes com mestre e jogador chegavam a 84–90 s na CI, no limite de 90 s. Com o ciclo parado, o quadro caía para 7 ms. A suavização de bordas e o filtro de visão quase não pesavam, ao contrário do mapa 3D (nota 0388).

## Decisão

O `MapStage` só desenha quando a cena mudou, enquanto um efeito toca ou quando uma textura animada (vídeo, WebP) troca de quadro. Quem muda a cena chama `frames.request()` (`render-on-demand.ts`). Por garantia, o mapa também é redesenhado uma vez por segundo. Vale para todos, com ou sem placa de vídeo.

## Alternativas descartadas

- **Limitar os quadros por segundo:** deixaria os efeitos e o arrasto travados e ainda gastaria com o mapa parado.
- **Só sem aceleração de vídeo:** a CI testaria um caminho diferente do que os jogadores usam.
- **Consultar as mudanças pendentes dentro do PixiJS:** depende de campos internos e não enxerga texturas nem filtros.
- **Desligar o brilho do retrato da vez no carrossel:** custa pouco (de 7 para 18 ms por quadro).
- **Aumentar o limite dos testes:** esconderia a lentidão.

## Consequências

- Código novo que mexe na cena 2D fora de `setScene`, da câmera e do ponteiro precisa chamar `frames.request()`. Se esquecer, a mudança aparece com até 1 s de atraso.
- O mapa 3D continua redesenhando sem parar.
- Os dados 3D da iniciativa ainda pesam sem placa enquanto rolam, por alguns segundos.
