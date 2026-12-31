# 0396 — Peças 3D dos tokens

## Contexto

Nos mapas 3D, todo token era um retrato plano em pé, sem espessura nem base sólida. A arte vista de cima ficava em pé, o que não faz sentido para esse tipo de desenho.

## Decisão

Na perspectiva e na ortográfica, `TokenRenderer3d` monta uma peça com pedestal sólido na cor do token, redondo ou quadrado conforme `look.shape`:

- **Retrato:** disco com espessura, em pé e sempre de frente para a câmera. O pedestal gira com `rotation` e mostra a seta de frente.
- **Arte pronta:** deitada sobre o pedestal, girando com ele.
- **Morto:** a peça fica deitada, com o X.
- **Oculto:** só a imagem translúcida, sem corpo.

Só o pedestal projeta sombra. A vista de topo continua plana, como o 2D. A área de clique acompanha a altura da peça.

## Alternativas descartadas

- **Girar o retrato com o token:** de perfil ou de costas, ninguém saberia quem é.
- **Sombra do retrato em pé:** giraria junto com a câmera e taparia a luz que o próprio token carrega.
- **Recortar o contorno da arte em volume:** pesado de gerar e frágil com bordas translúcidas.

## Consequências

- Não muda o protocolo nem o banco.
- É a peça padrão de quem não tem miniatura própria.
