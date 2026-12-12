# 0220 — Movimento com teclado no mapa 2D

**Contexto.** No visualizador 3D, as setas e WASD movem os tokens selecionados;
no 2D, o movimento dependia do mouse. A intenção `token.move` já distingue
caminhar de arrastar, mas o 2D não enviava o modo explicitamente.

**Decisão.** Com foco no canvas 2D, as setas e WASD andam no grid na direção
da tela (meia célula para Miúdo). Sem um token controlável selecionado,
movem a câmera. O teclado não toma as teclas dos formulários nem interfere
nas ferramentas de edição do mapa. Arrastar mantém o encaixe no grid e o
Shift para posição livre. Só o mestre pode atravessar obstáculos arrastando;
a caminhada do mestre também respeita colisão. Ao exibir uma cena 3D em
2D, a prévia reutiliza a geometria de colisão da cena.

**Alternativas descartadas.** Atalhos globais poderiam mover tokens durante
a edição de texto. Simular o arrasto para caminhar ignoraria a distinção que
o Host já aplica.

**Consequências.** O Host continua validando todas as intenções; não há
mudança de protocolo ou banco. A prévia de colisão nunca substitui a
posição autoritativa e movimentos recusados não ficam no mapa.
