# 0113 — Extração fiel de paredes 3D e novos tipos de parede

## Contexto

1. A extração automática de paredes a partir de modelos 3D (`extractWallsFrom3dMapDocument`) apresentava três imprecisões:
   - sinal invertido na rotação de yaw (`+sin` em vez de `-sin` para a convenção YXZ de `propTransform.ts`), além de ignorar `rotationXDegrees`, `rotationZDegrees` e `flipX`;
   - largura estimada por regex no nome do asset (`propWidthTiles`) em vez das dimensões reais do modelo (`rawBounds`, `scalePolicy`, `unitsPerTile`, `fitFootprint`) e assumindo sempre o eixo local X (virando em 90° modelos orientados no eixo Z);
   - blocos grossos/quadrados (torres, retornos de canto, pilares largos) reduzidos a uma linha simples ou cruz fixa de 0,44 tile.
2. O conjunto de tipos de parede (`wall`, `door`, `window`, `terrain_wall`) não cobria barreiras comuns de VTT (inspiradas nas paredes do Foundry VTT), e `terrain_wall` não bloqueava movimento.

## Decisão

1. **Extração 3D fiel:**
   - `AssetManager.serializePlacedProps()` passa a gravar `boundsTiles` opcionais (dimensões reais em tiles após `baseScale * scale`) em `SerializedProp`.
   - O Host passa `resolve3dAssetMetrics` (via `catalog3d.getEntry(key)`) para `extractWallsFrom3dMapDocument`, resolvendo mapas antigos ou importados com a mesma política de escala de `modelScalePolicy.ts`.
   - A projeção 2D usa o mesmo quaternion intrínseco YXZ (`qY * qX * qZ`) e `flipX` do renderizador 3D, escolhe automaticamente o eixo horizontal principal (X ou Z) para paredes finas e gera perímetro OBB rotacionado para blocos grossos/torres/pilares grandes.
   - `WallHudControls` ganha o botão **Reextrair 3D** em mapas 3D para recalcular `baked_3d` preservando paredes manuais.
   - O desenho manual de paredes em `MapStage` passa a ser livre (`0,01` célula) com ímã configurável (`snapWallPoint`): atrai primeiro pontas de paredes existentes (`0,18` célula, evitando frestas de luz/visão) e depois cantos, centros de aresta e centro de célula (`0,12` célula), com anel visual de encaixe e `Shift` para desativar o ímã.
2. **Novos tipos em `WallKind` (`PROTOCOL_VERSION = 72`):**
   - `terrain_wall`: agora também bloqueia movimento (além de visão/luz limitadas pela regra de dois cruzamentos).
   - `invisible_wall`: bloqueia movimento, permite luz e visão.
   - `ethereal_wall`: permite movimento, bloqueia luz e visão.
   - `secret_door`: porta clicável pelo mestre; enquanto fechada, é mascarada como `wall` em `viewOf`/`opsFor` para jogadores e recusada em `door.toggle` de jogador.
   - `one_way`: parede direcional — o lado esquerdo de `(x1, y1) → (x2, y2)` (indicado por seta no overlay do mestre) é transparente/passável; o lado direito bloqueia movimento, visão e luz.

## Alternativas descartadas

- **Extrair malha 3D completa (triângulos) no Host:** desnecessariamente pesado para o solver 2D de visibilidade e iluminação e exigiria carregar GLB/FBX/OBJ inteiros no processo main. Usar o OBB real do modelo resolve orientação, escala e espessura com custo O(1) por prop.

## Consequências

- `PROTOCOL_VERSION` sobe de `71` para `72`.
- Mapas 3D existentes podem ser atualizados com um clique em **Reextrair 3D** ou ao salvar novamente no editor 3D.
