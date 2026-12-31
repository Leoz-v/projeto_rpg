# 0392 — Organização e pivôs de objetos 3D

## Contexto

O mestre precisa alinhar pilares, espaçar postes e nivelar plataformas em terrenos irregulares. Girar sempre pelo centro dificulta manter uma peça fixa.

## Decisão

Na ferramenta Objetos, o alinhamento em X ou Z usa a posição do objeto principal. A distribuição ordena pelo eixo escolhido, desempata pelo ID e mantém os dois extremos. A partir de três objetos, os intermediários ficam a distâncias iguais, inclusive em frações de célula.

Igualar elevação soma a altura do terreno à elevação relativa do principal e calcula o deslocamento de cada base em relação ao solo local. Colocar no chão zera esse deslocamento. Repetir aplica a última operação de organização bem-sucedida à seleção atual do mapa.

O giro em Y de vários objetos usa a média das posições por padrão. O mestre também pode usar o objeto principal, girar cada peça no lugar ou clicar no mapa para escolher o centro de uma célula. Esc cancela a escolha. Os botões de giro, R, Shift+R, o controle deslizante e o anel Y usam o mesmo cálculo.

## Alternativas descartadas

- Arredondar as posições para células inteiras criaria intervalos desiguais.
- Copiar a elevação relativa manteria o desnível do terreno.
- Limitar a posição de cada peça na borda deformaria a seleção.

## Consequências

Cada operação válida que altera a seleção gera uma ação no histórico. O editor verifica os limites de posição e de elevação antes de aplicar as mudanças. O pivô e a operação para repetir duram até abrir ou criar outro mapa. A troca de camada também descarta a célula escolhida.
