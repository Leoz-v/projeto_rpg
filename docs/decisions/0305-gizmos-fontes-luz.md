# 0305 - Ajuste fino de fontes de luz

## Contexto

Muitas fontes de luz em mapas grandes poluem a vista do mestre. Mover um
emissor para encaixar a luz numa tocha não deve mover o objeto ou o token.

## Decisão

O botão de ícones é uma preferência local do mestre, compartilhada entre
visualizadores 2D e 3D. Um clique seleciona a fonte e apresenta um gizmo
com eixos ajustáveis por clique ou arraste; o clique direito mantém as
configurações. Na vista 3D, o gizmo usa setas de translação renderizadas
no espaço 3D, com as cores e o material de sobreposição do gizmo de rotação
do editor. Eixos vistos de ponta não oferecem uma alça falsa; a vista 2D
mantém seus controles de ajuste. O offset do emissor é salvo no registro da luz ou nos
ajustes da fonte embutida. O Host valida permissões e limites e recalcula
a exploração; os dois visualizadores usam o mesmo deslocamento.

## Alternativas descartadas

Mover o prop/token e editar o documento 3D alterariam a cena. A ocultação
dos ícones não deve desligar as luzes nem interferir na neblina.

## Consequências

Campanhas antigas continuam com offset zero. Fontes ligadas a tokens
continuam seguindo o portador; o estado usa a persistência JSON existente.
Protocolo 271.
