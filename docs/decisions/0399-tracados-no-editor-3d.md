# 0399 — Traçados no editor 3D

## Contexto

Pintar uma estrada ou escavar um rio exigia vários gestos para combinar relevo, materiais, água e objetos.

## Decisão

Em Traçados (9), Desenhar marca o centro de uma célula por clique. Selecionar e ajustar permite escolher um traçado no mapa ou na lista da camada, arrastar pontos e inserir um ponto com Shift + clique. Backspace retira o ponto selecionado ou o último, Esc cancela e Enter aplica. A troca de ferramenta, camada ou mapa descarta o rascunho. Curvas suaves usam arcos quadráticos nos cantos.

O pincel automático usa o algoritmo do RedSol em `terrainAutoTiler.ts` e `shapeFitter.ts`. Para trilhas e estradas, `fitMaskTilesCenterLocked` compara 37 amostras da faixa com as 12 formas RS2 e suas rotações. A prévia contorna os mesmos triângulos que serão pintados. O acostamento e a margem usam a mescla do solo base. O mestre pode nivelar a estrada e plantar nas margens.

O rio escava o terreno e agrupa as células molhadas em retângulos de água no mesmo nível, abaixo do ponto mais baixo do leito original. A prévia recorta os triângulos do leito nesse nível.

Cercas, muros, pontes e cercas vivas usam modelos do catálogo. As peças de ponte ficam à altura da extremidade mais alta. O editor prepara as mudanças de terreno em uma cópia e carrega os objetos antes de aplicar o conjunto em uma única ação do histórico.

## Alternativas descartadas

Guardar apenas o resultado impediria recuperar os pontos de controle. Criar um plano de água por célula multiplicaria o número de malhas.

## Consequências

O campo opcional `paths` guarda pontos, parâmetros, alterações de terreno e referências a objetos e líquidos. Ao editar ou apagar um traçado, o editor restaura as células que ainda correspondem ao resultado anterior e atualiza os registros de cruzamentos. Mapas antigos continuam abrindo, mas as estradas pintadas sem esses registros não têm pontos recuperáveis. Para representar rios em patamares, o mestre desenha cada trecho separadamente.
