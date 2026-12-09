# 0151 — Posicionamento das luzes pelo mestre

## Contexto

O painel Luz criava fontes pontuais no centro da câmera capturado ao abrir o painel, sem controle da posição ou forma de mover uma fonte existente.

## Decisão

Ao adicionar uma luz pontual ou escolher Mover em uma fonte existente, o mestre entra em um modo de posicionamento de uso único. O cursor muda, o painel indica a operação e Esc ou Cancelar a descartam. O clique é convertido pelas projeções já usadas nos mapas 2D e 3D, com precisão de centésimos de célula e rejeição de posições fora do mapa. O clique é consumido antes das ferramentas do canvas. Luzes presas a tokens continuam sendo adicionadas imediatamente.

## Alternativas descartadas

- Manter a criação no centro e exigir correção posterior.
- Criar um novo protocolo ou alterar o documento de mapa 3D: as intenções de sessão existentes já aceitam coordenadas e a mudança de posição.

## Consequências

A criação e a movimentação usam `light.add` e `light.update`, respectivamente; o Host permanece autoritativo. Nenhuma migração ou versão de protocolo nova. O posicionamento altera apenas X/Y das fontes de sessão, sem modificar altura, camada ou objetos de iluminação embutidos no mapa.
